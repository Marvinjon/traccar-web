import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import {
  Paper,
  Table,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
  Typography,
} from '@mui/material';
import { makeStyles } from 'tss-react/mui';
import { useTheme } from '@mui/material/styles';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import ReportFilter from './components/ReportFilter';
import { useTranslation } from '../common/components/LocalizationProvider';
import PageLayout from '../common/components/PageLayout';
import ReportsMenu from './components/ReportsMenu';
import useReportStyles from './common/useReportStyles';
import TableShimmer from '../common/components/TableShimmer';
import { useCatch } from '../reactHelper';
import fetchOrThrow from '../common/util/fetchOrThrow';
import { useAttributePreference } from '../common/util/preferences';
import {
  formatDistance,
  formatSpeed,
  formatVolume,
  formatNumericHours,
  formatStatus,
  getStatusColor,
} from '../common/util/formatter';
import { distanceFromMeters } from '../common/util/converter';
import { deviceEquality } from '../common/util/deviceEquality';

dayjs.extend(relativeTime);

const useStyles = makeStyles()((theme) => ({
  cardsRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
    gap: theme.spacing(2),
    padding: theme.spacing(0, 2, 2),
  },
  card: {
    padding: theme.spacing(2),
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
  },
  cardTitle: {
    color: theme.palette.text.secondary,
    fontSize: '0.75rem',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  cardValue: {
    fontSize: '1.75rem',
    fontWeight: 600,
    lineHeight: 1.1,
  },
  cardCaption: {
    color: theme.palette.text.secondary,
    fontSize: '0.75rem',
  },
  chartsRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
    gap: theme.spacing(2),
    padding: theme.spacing(0, 2, 2),
  },
  chartCard: {
    padding: theme.spacing(2),
    display: 'flex',
    flexDirection: 'column',
    minHeight: 320,
  },
  chartTitle: {
    fontSize: '0.875rem',
    fontWeight: 600,
    marginBottom: theme.spacing(1),
  },
  chartBody: {
    flex: 1,
    minHeight: 240,
  },
  statusCell: {
    fontWeight: 500,
  },
  success: { color: theme.palette.success.main },
  warning: { color: theme.palette.warning.main },
  error: { color: theme.palette.error.main },
  neutral: { color: theme.palette.neutral.main },
}));

const DashboardReportPage = () => {
  const { classes, cx } = useStyles();
  const { classes: reportClasses } = useReportStyles();
  const theme = useTheme();
  const t = useTranslation();

  const devices = useSelector(
    (state) => state.devices.items,
    deviceEquality(['id', 'name', 'status', 'lastUpdate', 'category']),
  );
  const positions = useSelector((state) => state.session.positions);

  const distanceUnit = useAttributePreference('distanceUnit');
  const speedUnit = useAttributePreference('speedUnit');
  const volumeUnit = useAttributePreference('volumeUnit');

  const [summaryByDevice, setSummaryByDevice] = useState(new Map());
  const [loading, setLoading] = useState(false);

  const deviceList = useMemo(
    () => Object.values(devices).sort((a, b) => a.name.localeCompare(b.name)),
    [devices],
  );

  const kpis = useMemo(() => {
    const total = deviceList.length;
    let online = 0;
    let offline = 0;
    let unknown = 0;
    let moving = 0;
    let stopped = 0;
    let alarms = 0;
    let ignitionOn = 0;

    deviceList.forEach((device) => {
      switch (device.status) {
        case 'online':
          online += 1;
          break;
        case 'offline':
          offline += 1;
          break;
        default:
          unknown += 1;
          break;
      }
      const position = positions[device.id];
      if (position) {
        const isMoving = position.attributes?.motion === true || (position.speed || 0) > 0;
        if (isMoving) {
          moving += 1;
        } else {
          stopped += 1;
        }
        if (position.attributes?.alarm) {
          alarms += 1;
        }
        if (position.attributes?.ignition === true) {
          ignitionOn += 1;
        }
      } else {
        stopped += 1;
      }
    });

    return { total, online, offline, unknown, moving, stopped, alarms, ignitionOn };
  }, [deviceList, positions]);

  const onShow = useCatch(async ({ deviceIds, groupIds, from, to }) => {
    const query = new URLSearchParams({ from, to, daily: false });
    let effectiveDeviceIds = deviceIds;
    if (!deviceIds.length && !groupIds.length) {
      effectiveDeviceIds = deviceList.map((d) => d.id);
    }
    effectiveDeviceIds.forEach((deviceId) => query.append('deviceId', deviceId));
    groupIds.forEach((groupId) => query.append('groupId', groupId));
    if (!effectiveDeviceIds.length && !groupIds.length) {
      setSummaryByDevice(new Map());
      return;
    }
    setLoading(true);
    try {
      const response = await fetchOrThrow(`/api/reports/summary?${query.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const data = await response.json();
      const map = new Map();
      data.forEach((row) => {
        const existing = map.get(row.deviceId);
        if (existing) {
          map.set(row.deviceId, {
            deviceId: row.deviceId,
            distance: (existing.distance || 0) + (row.distance || 0),
            averageSpeed: Math.max(existing.averageSpeed || 0, row.averageSpeed || 0),
            maxSpeed: Math.max(existing.maxSpeed || 0, row.maxSpeed || 0),
            engineHours: (existing.engineHours || 0) + (row.engineHours || 0),
            spentFuel: (existing.spentFuel || 0) + (row.spentFuel || 0),
          });
        } else {
          map.set(row.deviceId, row);
        }
      });
      setSummaryByDevice(map);
    } finally {
      setLoading(false);
    }
  });

  const statusChartData = useMemo(
    () => [
      { key: 'online', name: t('deviceStatusOnline'), value: kpis.online, color: theme.palette.success.main },
      { key: 'offline', name: t('deviceStatusOffline'), value: kpis.offline, color: theme.palette.error.main },
      { key: 'unknown', name: t('deviceStatusUnknown'), value: kpis.unknown, color: theme.palette.neutral.main },
    ],
    [kpis, theme, t],
  );

  const distanceChartData = useMemo(
    () =>
      deviceList
        .map((device) => {
          const summary = summaryByDevice.get(device.id);
          const meters = summary?.distance || 0;
          return {
            name: device.name,
            distance: Number(distanceFromMeters(meters, distanceUnit).toFixed(2)),
          };
        })
        .filter((row) => row.distance > 0)
        .sort((a, b) => b.distance - a.distance)
        .slice(0, 15),
    [deviceList, summaryByDevice, distanceUnit],
  );

  const renderLastUpdate = (device) => {
    if (!device.lastUpdate) {
      return '';
    }
    if (device.status === 'online') {
      return formatStatus(device.status, t);
    }
    return dayjs(device.lastUpdate).fromNow();
  };

  const renderCard = (titleKey, value, colorClass) => (
    <Paper key={titleKey} className={classes.card} elevation={2}>
      <span className={classes.cardTitle}>{t(titleKey)}</span>
      <span className={cx(classes.cardValue, colorClass)}>{value}</span>
    </Paper>
  );

  return (
    <PageLayout menu={<ReportsMenu />} breadcrumbs={['reportTitle', 'reportDashboard']}>
      <div className={reportClasses.header}>
        <ReportFilter onShow={onShow} deviceType="multiple" loading={loading} />
      </div>

      <div className={classes.cardsRow}>
        {renderCard('dashboardTotalDevices', kpis.total)}
        {renderCard('deviceStatusOnline', kpis.online, classes.success)}
        {renderCard('deviceStatusOffline', kpis.offline, classes.error)}
        {renderCard('deviceStatusUnknown', kpis.unknown, classes.neutral)}
        {renderCard('dashboardMoving', kpis.moving, classes.success)}
        {renderCard('dashboardStopped', kpis.stopped, classes.neutral)}
        {renderCard('dashboardAlarms', kpis.alarms, classes.error)}
        {renderCard('dashboardIgnitionOn', kpis.ignitionOn, classes.success)}
      </div>

      <div className={classes.chartsRow}>
        <Paper className={classes.chartCard} elevation={2}>
          <Typography className={classes.chartTitle}>{t('dashboardStatusBreakdown')}</Typography>
          <div className={classes.chartBody}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip
                  contentStyle={{
                    backgroundColor: theme.palette.background.default,
                    color: theme.palette.text.primary,
                  }}
                />
                <Legend />
                <Pie
                  data={statusChartData}
                  dataKey="value"
                  nameKey="name"
                  outerRadius="75%"
                  label={(entry) => `${entry.value}`}
                >
                  {statusChartData.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Paper>

        <Paper className={classes.chartCard} elevation={2}>
          <Typography className={classes.chartTitle}>{t('dashboardDistancePerVehicle')}</Typography>
          <div className={classes.chartBody}>
            {distanceChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={distanceChartData}
                  margin={{ top: 10, right: 20, left: 0, bottom: 40 }}
                >
                  <CartesianGrid stroke={theme.palette.divider} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="name"
                    stroke={theme.palette.text.primary}
                    interval={0}
                    angle={-30}
                    textAnchor="end"
                    height={60}
                  />
                  <YAxis stroke={theme.palette.text.primary} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: theme.palette.background.default,
                      color: theme.palette.text.primary,
                    }}
                  />
                  <Bar dataKey="distance" fill={theme.palette.primary.main} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Typography variant="body2" color="textSecondary" align="center">
                {t('sharedNoData')}
              </Typography>
            )}
          </div>
        </Paper>
      </div>

      <Table>
        <TableHead>
          <TableRow>
            <TableCell>{t('sharedDevice')}</TableCell>
            <TableCell>{t('deviceStatus')}</TableCell>
            <TableCell>{t('deviceLastUpdate')}</TableCell>
            <TableCell>{t('positionSpeed')}</TableCell>
            <TableCell>{t('sharedDistance')}</TableCell>
            <TableCell>{t('reportAverageSpeed')}</TableCell>
            <TableCell>{t('reportMaximumSpeed')}</TableCell>
            <TableCell>{t('reportEngineHours')}</TableCell>
            <TableCell>{t('reportSpentFuel')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {!loading ? (
            deviceList.map((device) => {
              const position = positions[device.id];
              const summary = summaryByDevice.get(device.id);
              const colorClass = classes[getStatusColor(device.status)];
              return (
                <TableRow key={device.id}>
                  <TableCell>{device.name}</TableCell>
                  <TableCell className={cx(classes.statusCell, colorClass)}>
                    {formatStatus(device.status, t)}
                  </TableCell>
                  <TableCell>{renderLastUpdate(device)}</TableCell>
                  <TableCell>
                    {position && position.speed != null
                      ? formatSpeed(position.speed, speedUnit, t)
                      : ''}
                  </TableCell>
                  <TableCell>
                    {summary?.distance != null
                      ? formatDistance(summary.distance, distanceUnit, t)
                      : ''}
                  </TableCell>
                  <TableCell>
                    {summary?.averageSpeed > 0
                      ? formatSpeed(summary.averageSpeed, speedUnit, t)
                      : ''}
                  </TableCell>
                  <TableCell>
                    {summary?.maxSpeed > 0 ? formatSpeed(summary.maxSpeed, speedUnit, t) : ''}
                  </TableCell>
                  <TableCell>
                    {summary?.engineHours > 0 ? formatNumericHours(summary.engineHours, t) : ''}
                  </TableCell>
                  <TableCell>
                    {summary?.spentFuel > 0 ? formatVolume(summary.spentFuel, volumeUnit, t) : ''}
                  </TableCell>
                </TableRow>
              );
            })
          ) : (
            <TableShimmer columns={9} />
          )}
        </TableBody>
      </Table>
    </PageLayout>
  );
};

export default DashboardReportPage;
