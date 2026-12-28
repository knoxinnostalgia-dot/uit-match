import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api } from '../api';
import { useVisibleRefresh } from '../refresh';
import { useAuth } from '../state';
import { photoUrl } from '../names';
import BrandMark from './BrandMark';
import Glyph from './Glyph';
import SoundToggle from './SoundToggle';

const links = [
  ['/discover', 'Discover', 'discover'],
  ['/admirers', 'Likes', 'likes'],
  ['/matches', 'Matches', 'matches'],
  ['/free-time', 'Free time', 'time'],
  ['/profile', 'Profile', 'profile'],
] as const;

export default function NavBar() {
  const { profile, signOut, moderator } = useAuth();
  const [counts, setCounts] = useState({ unread: 0, likes: 0 });
  const [issue, setIssue] = useState('');
  useVisibleRefresh(async () => {
    const data = await api<typeof counts>('/api/notifications');
    setCounts(data);
  }, 30000, 90000, 'badges');

  return <header className="site-header">
    <NavLink to="/discover" className="brand"><BrandMark /><span>UIT <em>Match</em></span></NavLink>
    <nav className="site-nav" aria-label="Main">
      {links.map(([to, label, icon]) => {
        const count = icon === 'matches' ? counts.unread : icon === 'likes' ? counts.likes : 0;
        return <NavLink key={to} to={to} className={({ isActive }) => isActive ? 'active' : ''}>
          <Glyph name={icon} /><span>{label}</span>
          {count > 0 && <span className="nav-badge" aria-label={count + ' unread'}>{count > 99 ? '99+' : count}</span>}
        </NavLink>;
      })}
    </nav>
    <div className="site-user">
      {moderator && <NavLink to="/moderation" aria-label="Review reports" className="glass-icon"><Glyph name="safety" /></NavLink>}
      <SoundToggle />
      <NavLink to="/profile" className="profile-link" aria-label="My profile">
        <img className="avatar sm" src={photoUrl(profile?.photos, profile?.displayName)} alt="" />
      </NavLink>
      <button type="button" className="glass-icon" aria-label="Sign out" title="Sign out"
        onClick={() => signOut().catch(() => setIssue('Sign out failed. Reconnect and try again.'))}><Glyph name="leave" /></button>
    </div>
    {issue && <button role="alert" className="error-box" onClick={() => setIssue('')}>{issue}</button>}
  </header>;
}
