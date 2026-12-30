import type { ReactNode } from 'react';

/** Some buttons of the toolbar that belong together, under their name. */
export function ToolGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="tool-group" role="group" aria-label={title}>
      <span className="tool-group-title" aria-hidden="true">
        {title}
      </span>
      <div className="tool-row">{children}</div>
    </div>
  );
}
