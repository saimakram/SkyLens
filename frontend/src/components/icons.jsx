// One icon system for the whole app: Lucide glyphs (via react-icons/lu), uniform 1.9 stroke, tree-shaken by esbuild.
import {
  LuPlane, LuPlaneTakeoff, LuPlaneLanding, LuLayoutDashboard, LuTable, LuClock, LuMapPin, LuMap, LuRoute, LuCloudSun, LuChartLine,
  LuChartColumn, LuWorkflow, LuDatabase, LuFileText, LuSearch, LuRefreshCw, LuMenu, LuX, LuChevronDown, LuChevronRight, LuChevronLeft,
  LuSettings, LuActivity, LuTriangleAlert, LuCircleCheck, LuCircleX, LuBuilding2, LuRadar, LuWind, LuDroplets, LuThermometer, LuDownload,
  LuPlay, LuPause, LuInfo, LuLock, LuExternalLink, LuArrowRight, LuArrowUpDown, LuArrowUp, LuArrowDown, LuTrendingUp, LuGauge, LuLayers,
  LuHourglass, LuHouse, LuSun, LuCloud, LuCloudRain, LuCloudSnow, LuCloudLightning, LuCloudFog, LuGlobe, LuCalendarDays, LuFilterX,
  LuServer, LuShieldCheck, LuCircleHelp, LuSparkles, LuBookOpen, LuPercent, LuUsers, LuWaypoints, LuFileSpreadsheet, LuUserRound,
  LuCircleAlert, LuTimer, LuBan, LuCheck, LuBoxes, LuLoaderCircle,
} from "react-icons/lu";

const MAP = {
  overview: LuLayoutDashboard, home: LuHouse, search: LuSearch, etl: LuWorkflow, eda: LuChartColumn, delays: LuTimer, airports: LuBuilding2,
  flights: LuPlane, plane: LuPlane, takeoff: LuPlaneTakeoff, landing: LuPlaneLanding, map: LuMap, route: LuRoute, routes: LuWaypoints,
  weather: LuCloudSun, explorer: LuTable, table: LuTable, report: LuFileText, data: LuDatabase, settings: LuSettings, about: LuInfo,
  refresh: LuRefreshCw, download: LuDownload, play: LuPlay, pause: LuPause, check: LuCheck, x: LuX, alert: LuTriangleAlert, menu: LuMenu,
  swap: LuArrowUpDown, lock: LuLock, clock: LuClock, pin: LuMapPin, chart: LuChartLine, bars: LuChartColumn, activity: LuActivity,
  radar: LuRadar, wind: LuWind, drop: LuDroplets, thermo: LuThermometer, external: LuExternalLink, arrow: LuArrowRight, up: LuArrowUp,
  down: LuArrowDown, trend: LuTrendingUp, gauge: LuGauge, layers: LuLayers, hourglass: LuHourglass, sun: LuSun, cloud: LuCloud,
  rain: LuCloudRain, snow: LuCloudSnow, storm: LuCloudLightning, fog: LuCloudFog, globe: LuGlobe, calendar: LuCalendarDays,
  "filter-x": LuFilterX, server: LuServer, shield: LuShieldCheck, help: LuCircleHelp, sparkles: LuSparkles, book: LuBookOpen,
  percent: LuPercent, users: LuUsers, sheet: LuFileSpreadsheet, user: LuUserRound, ok: LuCircleCheck, fail: LuCircleX, warn: LuCircleAlert,
  ban: LuBan, boxes: LuBoxes, loader: LuLoaderCircle, chev: LuChevronDown, "chev-r": LuChevronRight, "chev-l": LuChevronLeft,
};
export function Icon({ name, size = 18, className = "", title }) {
  const C = MAP[name] || LuInfo;
  return <C className={`icon ${className}`} size={size} strokeWidth={1.9} aria-hidden={title ? undefined : true} aria-label={title} role={title ? "img" : undefined} focusable="false" />;
}
