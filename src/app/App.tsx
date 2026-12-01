import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router';
import { Shell } from './Shell';
import { ShellProvider } from './shellContext';
import { RequireOnboarded } from './RequireOnboarded';
import { NativeBridge } from './NativeBridge';
import { AutoSync } from './AutoSync';
import { HostSave } from './HostSave';
import { HostOnboardingGate } from './HostGate';
import { MorningScreen } from '@/features/morning/MorningScreen';
import { CampfireScreen } from '@/features/campfire/CampfireScreen';
import { isHosted } from '@/lib/claude/host';

// The two daily screens load with the app; everything else arrives when first opened.
const YouScreen = lazy(() => import('@/features/you/YouScreen').then((m) => ({ default: m.YouScreen })));
const MapScreen = lazy(() => import('@/features/map/MapScreen').then((m) => ({ default: m.MapScreen })));
const PeopleScreen = lazy(() => import('@/features/people/PeopleScreen').then((m) => ({ default: m.PeopleScreen })));
const VaultScreen = lazy(() => import('@/features/vault/VaultScreen').then((m) => ({ default: m.VaultScreen })));
const OnboardingScreen = lazy(() => import('@/features/onboarding/OnboardingScreen').then((m) => ({ default: m.OnboardingScreen })));
const EditorsRoutes = lazy(() => import('@/features/editors/EditorsRoutes').then((m) => ({ default: m.EditorsRoutes })));
const ProgressScreen = lazy(() => import('@/features/progress/ProgressScreen').then((m) => ({ default: m.ProgressScreen })));
const NowScreen = lazy(() => import('@/features/now/NowScreen').then((m) => ({ default: m.NowScreen })));
const WebScreen = lazy(() => import('@/features/web/WebScreen').then((m) => ({ default: m.WebScreen })));
const UpcomingScreen = lazy(() => import('@/features/upcoming/UpcomingScreen').then((m) => ({ default: m.UpcomingScreen })));
const TrackersScreen = lazy(() => import('@/features/trackers/TrackersScreen').then((m) => ({ default: m.TrackersScreen })));
const NotebookScreen = lazy(() => import('@/features/notebook/NotebookScreen').then((m) => ({ default: m.NotebookScreen })));
const CardsScreen = lazy(() => import('@/features/cards/CardsScreen').then((m) => ({ default: m.CardsScreen })));
const JourneyScreen = lazy(() => import('@/features/journey/JourneyScreen').then((m) => ({ default: m.JourneyScreen })));
const MoreScreen = lazy(() => import('@/features/more/MoreScreen').then((m) => ({ default: m.MoreScreen })));
const ReadScreen = lazy(() => import('@/features/more/ReadScreen').then((m) => ({ default: m.ReadScreen })));
const SiriScreen = lazy(() => import('@/features/more/SiriScreen').then((m) => ({ default: m.SiriScreen })));
const SpeedScreen = lazy(() => import('@/features/more/SpeedScreen').then((m) => ({ default: m.SpeedScreen })));
const VoiceCheckScreen = lazy(() => import('@/features/more/VoiceCheckScreen').then((m) => ({ default: m.VoiceCheckScreen })));
const GoalsScreen = lazy(() => import('@/features/goals/GoalsScreen').then((m) => ({ default: m.GoalsScreen })));
const FeelingsScreen = lazy(() => import('@/features/feelings/FeelingsScreen').then((m) => ({ default: m.FeelingsScreen })));
const FoodScreen = lazy(() => import('@/features/food/FoodScreen').then((m) => ({ default: m.FoodScreen })));
const CalendarScreen = lazy(() => import('@/features/calendar/CalendarScreen').then((m) => ({ default: m.CalendarScreen })));
const BriefScreen = lazy(() => import('@/features/brief/BriefScreen').then((m) => ({ default: m.BriefScreen })));
const CalendarMirror = lazy(() => import('@/features/calendar/CalendarMirror').then((m) => ({ default: m.CalendarMirror })));
// The claude.ai build only: the voice session above every screen, and the console as the home screen.
const VoiceSessionProvider = lazy(() => import('@/features/console/session').then((m) => ({ default: m.VoiceSessionProvider })));
const ConsoleScreen = lazy(() => import('@/features/console/ConsoleScreen').then((m) => ({ default: m.ConsoleScreen })));
const TalkScreen = lazy(() => import('@/features/talk/TalkScreen').then((m) => ({ default: m.TalkScreen })));
const SyncScreen = lazy(() => import('@/features/vault/SyncScreen').then((m) => ({ default: m.SyncScreen })));
const HealthScreen = lazy(() => import('@/features/health/HealthScreen').then((m) => ({ default: m.HealthScreen })));
const MoneyScreen = lazy(() => import('@/features/money/MoneyScreen').then((m) => ({ default: m.MoneyScreen })));
const TodosScreen = lazy(() => import('@/features/todos/TodosScreen').then((m) => ({ default: m.TodosScreen })));
const StudyScreen = lazy(() => import('@/features/study/StudyScreen').then((m) => ({ default: m.StudyScreen })));
const BackupDriveScreen = lazy(() => import('@/features/backup/BackupDriveScreen').then((m) => ({ default: m.BackupDriveScreen })));
const WeekScreen = lazy(() => import('@/features/week/WeekScreen').then((m) => ({ default: m.WeekScreen })));
const CutScreen = lazy(() => import('@/features/cut/CutScreen').then((m) => ({ default: m.CutScreen })));
const WorkScreen = lazy(() => import('@/features/work/WorkScreen').then((m) => ({ default: m.WorkScreen })));

/** Quiet paper while a chunk loads; never a spinner. */
function Quiet() {
  return <div className="min-h-[40vh] bg-coal" aria-busy="true" />;
}

/** Claude on the page (the claude.ai build) puts the voice session above the screens; other builds render them as they are. */
function Voice({ children }: { children: ReactNode }) {
  return isHosted() ? <VoiceSessionProvider>{children}</VoiceSessionProvider> : <>{children}</>;
}

/** `/`: the voice console where Claude is on the page, the morning letter everywhere else. */
function Home() {
  return isHosted() ? <ConsoleScreen /> : <MorningScreen />;
}

/**
 * HashRouter keeps deep links working from any static host (artifact preview, file://, Capacitor)
 * without server rewrites. Switch to BrowserRouter when a real host with rewrites exists.
 */
export function App() {
  return (
    <HashRouter>
      <ShellProvider>
        <NativeBridge />
        <AutoSync />
        <HostSave />
        {isHosted() ? (
          <Suspense fallback={null}>
            <CalendarMirror />
          </Suspense>
        ) : null}
        <Suspense fallback={<Quiet />}>
          <Voice>
          <Routes>
            {/* The claude.ai build holds the onboarding back until the store has said whether a game waits there. */}
            <Route path="/onboarding/*" element={<HostOnboardingGate><OnboardingScreen /></HostOnboardingGate>} />
            {/* Outside the onboarding guard: a fresh phone links here to pull an existing game. */}
            <Route element={<Shell />}>
              <Route path="sync" element={<SyncScreen />} />
            </Route>
            <Route element={<RequireOnboarded />}>
              <Route element={<Shell />}>
                <Route index element={<Home />} />
                <Route path="morning" element={<MorningScreen />} />
                <Route path="campfire" element={<CampfireScreen />} />
                <Route path="you" element={<YouScreen />} />
                <Route path="map" element={<MapScreen />} />
                <Route path="people" element={<PeopleScreen />} />
                <Route path="progress" element={<ProgressScreen />} />
                <Route path="now/*" element={<NowScreen />} />
                <Route path="web" element={<WebScreen />} />
                <Route path="upcoming" element={<UpcomingScreen />} />
                <Route path="trackers/*" element={<TrackersScreen />} />
                <Route path="notebook/*" element={<NotebookScreen />} />
                <Route path="cards/*" element={<CardsScreen />} />
                <Route path="journey/*" element={<JourneyScreen />} />
                <Route path="read" element={<ReadScreen />} />
                <Route path="more" element={<MoreScreen />} />
                <Route path="siri" element={<SiriScreen />} />
                <Route path="health" element={<HealthScreen />} />
                <Route path="speed" element={<SpeedScreen />} />
                <Route path="voicecheck" element={<VoiceCheckScreen />} />
                <Route path="goals/*" element={<GoalsScreen />} />
                <Route path="food/*" element={<FoodScreen />} />
                <Route path="feelings/*" element={<FeelingsScreen />} />
                <Route path="calendar" element={<CalendarScreen />} />
                <Route path="talk" element={<TalkScreen />} />
                <Route path="vault/*" element={<VaultScreen />} />
                <Route path="edit/*" element={<EditorsRoutes />} />
                <Route path="brief" element={<BriefScreen />} />
                <Route path="money/*" element={<MoneyScreen />} />
                <Route path="todos" element={<TodosScreen />} />
                <Route path="study/*" element={<StudyScreen />} />
                <Route path="backup-drive" element={<BackupDriveScreen />} />
                <Route path="week/*" element={<WeekScreen />} />
                <Route path="cut" element={<CutScreen />} />
                <Route path="work/*" element={<WorkScreen />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Voice>
        </Suspense>
      </ShellProvider>
    </HashRouter>
  );
}
