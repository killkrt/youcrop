import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { App } from './App.tsx';
import { fakeServer, fakeUpload, projectWith } from './testing.ts';

const file = new File(['film'], 'Été & sea.mov', { type: 'video/quicktime' });

beforeEach(() => window.history.replaceState(null, '', '/'));

async function chooseFile() {
  render(<App />);
  await userEvent.upload(screen.getByLabelText('Or a video file from this computer'), file);
}

test('a chosen file is uploaded, then its Project opens', async () => {
  const project = projectWith({ status: 'downloading', progress: null });
  fakeServer({ 'GET /api/projects/p1': project });
  const upload = fakeUpload();

  await chooseFile();

  expect(screen.getByText('Uploading Été & sea.mov: 0%')).toBeVisible();
  expect(upload.latest().url).toBe(
    'POST /api/projects/upload?name=%C3%89t%C3%A9%20%26%20sea.mov',
  );
  expect(upload.latest().sent).toBe(file);
  upload.progress(0.426);
  expect(screen.getByText('Uploading Été & sea.mov: 42%')).toBeVisible();
  upload.progress(1);
  expect(screen.getByText('Checking Été & sea.mov…')).toBeVisible();

  await upload.answer(201, JSON.stringify(project));

  expect(await screen.findByRole('heading', { name: 'Surfing at dawn' })).toBeVisible();
  expect(window.location.pathname).toBe('/projects/p1');
});

test('an upload can be cancelled', async () => {
  fakeServer({});
  const upload = fakeUpload();
  await chooseFile();

  await userEvent.click(screen.getByRole('button', { name: 'Cancel the upload' }));

  expect(upload.latest().aborted).toBe(true);
  expect(screen.getByLabelText('Video link')).toBeVisible();
  expect(window.location.pathname).toBe('/');
});

test.each([
  ['the reason of the server', 422, '{"message":"This file has no video in it"}', 'This file has no video in it'],
  ['that a proxy has a limit', 413, '<h1>Too large</h1>', 'A proxy refuses files this large'],
  ['a plain reason when something else answers', 502, '<h1>Oops</h1>', 'Cannot reach the server'],
])('a refused file shows %s', async (_case, status, body, reason) => {
  fakeServer({});
  const upload = fakeUpload();
  await chooseFile();

  await upload.answer(status, body);

  expect(screen.getByText(`Été & sea.mov could not be uploaded: ${reason}`)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Or a video file from this computer')).toBeVisible();
});

test('the browser warns before it closes the page, only during the upload', async () => {
  fakeServer({});
  const upload = fakeUpload();
  const isHeld = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await chooseFile();
  expect(isHeld()).toBe(true);

  await upload.cutOff();

  expect(screen.getByText('Été & sea.mov could not be uploaded: Cannot reach the server')).toBeVisible();
  expect(isHeld()).toBe(false);
});
