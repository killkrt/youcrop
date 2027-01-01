import { type SubmitEvent, useEffect, useState } from 'react';
import type { LinkAnswer, LinkedVideo, Quality } from '../shared/project.ts';
import { createProject, lookUpLink, messageOf } from './api.ts';
import { Icon } from './Icon.tsx';
import { navigate } from './navigation.tsx';
import { VideoUpload } from './VideoUpload.tsx';

/** Long enough not to look up a link while it is being typed. */
const LOOK_UP_AFTER_MS = 300;

/** What to offer first when choosing a file. Browsers do not count all of these as videos. */
const VIDEO_FILES = 'video/*,.mkv,.avi,.ts,.mts,.m2ts,.mpg,.vob,.wmv,.flv,.ogv';

/** A new Project, from a file or from a pasted link: look the video up, choose a quality, create. */
export function NewProjectForm() {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [video, setVideo] = useState<LinkAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const link = text.trim();
  const isLink = /^https?:\/\/\S+$/i.test(link);

  useEffect(() => {
    setVideo(null);
    setError(null);
    if (!isLink) return;
    // Only the answer about the latest link counts.
    let current = true;
    const timer = setTimeout(() => {
      lookUpLink(link).then(
        (found) => current && setVideo(found),
        (reason) => current && setError(messageOf(reason)),
      );
    }, LOOK_UP_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [link, isLink]);

  if (file !== null) return <VideoUpload file={file} onCancel={() => setFile(null)} />;
  return (
    <section className="panel">
      <label className="field">
        Video link
        <input
          type="url"
          placeholder="https://"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {link !== '' && !isLink && <p>Paste a link that starts with http:// or https://</p>}
      {isLink && video === null && error === null && <p>Looking up the video…</p>}
      {error !== null && <p role="alert">{error}</p>}
      {video !== null && <FoundVideo link={link} video={video} />}
      {link === '' && (
        <label className="field">
          Or a video file from this computer
          <input
            type="file"
            accept={VIDEO_FILES}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
      )}
    </section>
  );
}

/** Warns first when the video already has a Project. */
function FoundVideo({ link, video }: { link: string; video: LinkAnswer }) {
  const [createAnyway, setCreateAnyway] = useState(false);
  const { existingProjectId } = video;

  if (existingProjectId === null || createAnyway) return <CreateProject link={link} video={video} />;
  return (
    <div className="found">
      <p className="found-title">{video.title}</p>
      <p role="alert">This video already has a Project</p>
      <div className="actions">
        <button
          type="button"
          className="primary"
          onClick={() => navigate(`/projects/${existingProjectId}`)}
        >
          Open the existing Project
        </button>
        <button type="button" onClick={() => setCreateAnyway(true)}>
          Create a new Project
        </button>
      </div>
    </div>
  );
}

function CreateProject({ link, video }: { link: string; video: LinkedVideo }) {
  const [quality, setQuality] = useState(video.defaultQuality);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (event: SubmitEvent) => {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const { id } = await createProject({ link, quality });
      navigate(`/projects/${id}`);
    } catch (reason) {
      setError(messageOf(reason));
      setCreating(false);
    }
  };

  return (
    <form className="found" onSubmit={create}>
      <p className="found-title">{video.title}</p>
      <label className="field">
        Source quality
        <select
          value={video.qualities.indexOf(quality)}
          onChange={(event) => setQuality(video.qualities[Number(event.target.value)] ?? null)}
        >
          {video.qualities.map((option, index) => (
            <option key={option} value={index}>
              {qualityLabel(option)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="primary" disabled={creating}>
        <Icon name="plus" />
        Create Project
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}

function qualityLabel(quality: Quality): string {
  return quality === null ? 'Original' : `${quality}p`;
}
