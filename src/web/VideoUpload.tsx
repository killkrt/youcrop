import { useEffect, useState } from 'react';
import { messageOf, uploadVideo } from './api.ts';
import { navigate } from './navigation.tsx';

/** Sends a file to the server, then opens its new Project. Taking it off the page stops it. */
export function VideoUpload({ file, onCancel }: { file: File; onCancel(): void }) {
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    // The browser asks for a confirmation before it closes the page.
    window.addEventListener('beforeunload', (event) => event.preventDefault(), { signal });
    setProgress(0);
    setError(null);
    uploadVideo(file, { signal, onProgress: setProgress }).then(
      ({ id }) => !signal.aborted && navigate(`/projects/${id}`),
      (reason) => {
        if (signal.aborted) return;
        stop.abort();
        setError(messageOf(reason));
      },
    );
    return () => stop.abort();
  }, [file]);

  if (error !== null) {
    return (
      <section className="panel">
        <p role="alert">
          {file.name} could not be uploaded: {error}
        </p>
        <button type="button" onClick={onCancel}>
          Back
        </button>
      </section>
    );
  }
  return (
    <section className="panel">
      <p>
        {progress < 1
          ? `Uploading ${file.name}: ${Math.floor(progress * 100)}%`
          : `Checking ${file.name}…`}
      </p>
      <progress aria-label="Upload progress" value={progress < 1 ? progress : undefined} />
      <p>Keep this page open until the upload ends.</p>
      <button type="button" onClick={onCancel}>
        Cancel the upload
      </button>
    </section>
  );
}
