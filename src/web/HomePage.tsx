import { NewProjectForm } from './NewProjectForm.tsx';
import { StatusPanel } from './StatusPanel.tsx';

export function HomePage() {
  return (
    <>
      <h1>youcrop</h1>
      <NewProjectForm />
      <StatusPanel />
    </>
  );
}
