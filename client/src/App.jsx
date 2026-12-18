// Route table. Every page renders inside Layout (header + nav).
import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import RequireAuth from './auth/RequireAuth.jsx';
import Landing from './pages/Landing.jsx';
import ChallengeBrowse from './pages/ChallengeBrowse.jsx';
import ChallengeDetail from './pages/ChallengeDetail.jsx';
import ChallengeEditor from './pages/ChallengeEditor.jsx';
import GameDetail from './pages/GameDetail.jsx';
import Home from './pages/Home.jsx';
import Invite from './pages/Invite.jsx';
import Leaderboards from './pages/Leaderboards.jsx';
import Library from './pages/Library.jsx';
import ModDetail from './pages/ModDetail.jsx';
import Mods from './pages/Mods.jsx';
import MyChallenges from './pages/MyChallenges.jsx';
import NewMod from './pages/NewMod.jsx';
import NotFound from './pages/NotFound.jsx';
import TestConsole from './pages/TestConsole.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Landing />} />
        {/* Outside RequireAuth: a signed-out visitor sees the sign-in options for the invite. */}
        <Route path="/invite" element={<Invite />} />
        <Route element={<RequireAuth />}>
          <Route path="/home" element={<Home />} />
          <Route path="/library" element={<Library />} />
          <Route path="/games/:appId" element={<GameDetail />} />
          <Route path="/challenges" element={<ChallengeBrowse />} />
          <Route path="/challenges/mine" element={<MyChallenges />} />
          <Route path="/challenges/new" element={<ChallengeEditor />} />
          <Route path="/challenges/:id" element={<ChallengeDetail />} />
          <Route path="/challenges/:id/edit" element={<ChallengeEditor />} />
          <Route path="/leaderboards" element={<Leaderboards />} />
          <Route path="/mods" element={<Mods />} />
          <Route path="/mods/new" element={<NewMod />} />
          <Route path="/mods/:id" element={<ModDetail />} />
          <Route path="/console" element={<TestConsole />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
