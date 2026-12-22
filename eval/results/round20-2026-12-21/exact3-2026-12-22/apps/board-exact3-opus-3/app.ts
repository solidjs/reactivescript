import * as api from './src/api.js';
import { BoardSession, ArchiveSession, type BoardView, type ArchiveView } from './board';

// The board page and the archive page each live in one session. A session starts when its page's feed opens and ends
// when Exact cancels the feed (the page is left), so a page opened again starts afresh. Commands act on the open one.
let board: BoardSession | null = null;
let archive: ArchiveSession | null = null;

const live = <T>(stream: ReadableStream<T>): T => stream as unknown as T;

// A feed answers with a stream of views: the web host reads each one as the resource's latest answer. The signature
// names the view itself, which is what Contract checks each answer against.
export function boardFeed(visit: number): BoardView {
  let session: BoardSession | null = null;
  return live(new ReadableStream<BoardView>({
    start(controller) {
      board?.close();
      session = new BoardSession(api, view => controller.enqueue(view));
      board = session;
      session.start();
    },
    cancel() {
      session?.close();
      if (board === session) board = null;
    },
  }));
}

export function archiveFeed(visit: number): ArchiveView {
  let session: ArchiveSession | null = null;
  return live(new ReadableStream<ArchiveView>({
    start(controller) {
      archive?.close();
      session = new ArchiveSession(api, view => controller.enqueue(view));
      archive = session;
      session.start();
    },
    cancel() {
      session?.close();
      if (archive === session) archive = null;
    },
  }));
}

export function doRetry(column: string): boolean {
  board?.retry(column);
  return true;
}

export function doMove(id: number, direction: string): boolean {
  board?.move(id, direction);
  return true;
}

export function doAddCard(title: string): boolean {
  board?.add(title);
  return true;
}

export function doSelect(id: number): boolean {
  board?.select(id);
  return true;
}

export function doRename(title: string): boolean {
  board?.rename(title);
  return true;
}

export function doArchive(): boolean {
  board?.archive();
  return true;
}

export function doToggle(itemId: number): boolean {
  board?.toggle(itemId);
  return true;
}

export function doAddItem(text: string): boolean {
  board?.addItem(text);
  return true;
}

export function doRestore(id: number): boolean {
  archive?.restore(id);
  return true;
}
