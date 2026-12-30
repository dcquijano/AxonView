import { useEffect, useState } from 'react';

export const loadWorkspace = () => import('./RemoteDesktopWorkspace');

export default function RemoteView() {
  const [view, setView] = useState(null);
  useEffect(() => {
    let active = true;
    loadWorkspace().then(({ default: Workspace }) => {
      if (active) setView(<Workspace />);
    }).catch(() => {
      if (active) setView(
        <div role="alert" className="p-6 text-center">
          Could not load Remote Desktop.{' '}
          <button type="button" className="underline" onClick={() => window.location.reload()}>Reload AxonView</button>
        </div>
      );
    });
    return () => { active = false; };
  }, []);
  return view ?? <p role="status" className="p-6 text-center">Loading Remote Desktop…</p>;
}
