import React from 'react';
import { createRoot } from 'react-dom/client';
import { VideoPlayer } from '../../src/components/player/VideoPlayer';
import '../../src/styles.css';
import '../../src/pages/titles.css';

createRoot(document.getElementById('root')!).render(
  <main>
    <VideoPlayer
      showId="sintel-fixture"
      season={1}
      episode={0}
      title="Sintel"
      poster="/films/sintel-backdrop.webp"
      autoplay
      autoNext={false}
      theater={false}
      onTheaterChange={() => {}}
    />
    <input aria-label="Раздаваемое видео" type="file" hidden />
  </main>,
);
