import { Icon } from './Icon.tsx';
import { NewProjectForm } from './NewProjectForm.tsx';
import { ProjectList } from './ProjectList.tsx';
import { StatusPanel } from './StatusPanel.tsx';

export function HomePage() {
  return (
    <>
      <h1 className="brand">
        <Icon name="scissors" />
        youcrop
      </h1>
      <NewProjectForm />
      <ProjectList />
      <StatusPanel />
    </>
  );
}
