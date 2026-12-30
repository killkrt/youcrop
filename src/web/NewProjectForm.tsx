import { type SubmitEvent, useEffect, useState } from 'react';
import type { LinkedVideo, Quality } from '../shared/project.ts';
import { createProject, lookUpLink, messageOf } from './api.ts';
import { navigate } from './navigation.tsx';

/** Long enough not to look up a link while it is being typed. */
const LOOK_UP_AFTER_MS = 300;

/** From a pasted link to a new Project: look the video up, choose a quality, create. */
export function NewProjectForm() {
  const [text, setText] = useState('');
  const [video, setVideo] = useState<LinkedVideo | null>(null);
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

  return (
    <section>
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
      {video !== null && <CreateProject link={link} video={video} />}
    </section>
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
    <form onSubmit={create}>
      <p>{video.title}</p>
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
      <button type="submit" disabled={creating}>
        Create Project
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}

function qualityLabel(quality: Quality): string {
  return quality === null ? 'Original' : `${quality}p`;
}
