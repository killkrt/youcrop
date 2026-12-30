import { HomePage } from './HomePage.tsx';
import { Icon } from './Icon.tsx';
import { Link, usePath } from './navigation.tsx';
import { ProjectPage } from './ProjectPage.tsx';

export function App() {
  const path = usePath();
  const projectId = /^\/projects\/([^/]+)$/.exec(path)?.[1];
  return (
    <main>
      {projectId === undefined ? (
        <HomePage />
      ) : (
        <>
          <nav className="topbar">
            <Link to="/">
              <Icon name="scissors" />
              youcrop
            </Link>
          </nav>
          <ProjectPage key={projectId} id={projectId} />
        </>
      )}
    </main>
  );
}
