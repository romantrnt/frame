declare module 'webtorrent/dist/webtorrent.min.js' {
  class WebTorrent {
    constructor(options: {
      dht?: boolean;
      lsd?: boolean;
      webSeeds?: boolean;
      maxConns?: number;
      uploadLimit?: number;
      tracker?: { rtcConfig: RTCConfiguration };
    });
    createServer(options: { controller: ServiceWorkerRegistration; origin: false }): void;
    add(
      magnet: string,
      options: {
        deselect: boolean;
        destroyStoreOnDestroy: boolean;
        storeCacheSlots: number;
        uploads: number;
      },
      callback: (torrent: Torrent) => void,
    ): void;
    on(event: 'error', listener: (error: Error) => void): void;
    destroy(): void;
  }

  type TorrentFile = {
    name: string;
    length: number;
    streamURL: string;
  };
  export type Torrent = {
    files: TorrentFile[];
    length: number;
    pieceLength: number;
    numPeers: number;
    downloadSpeed: number;
    uploadSpeed: number;
    received: number;
    on(event: 'error', listener: (error: Error) => void): void;
  };

  export default WebTorrent;
}
