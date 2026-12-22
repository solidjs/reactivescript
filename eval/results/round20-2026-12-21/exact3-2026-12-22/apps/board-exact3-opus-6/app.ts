import * as api from './src/api.js';
import * as store from './store';

void api;


export function watchBoard(): store.View { return store.watch() as unknown as store.View; }
export function doOpen(name: string): boolean { return store.openPage(name); }
export function doRetry(col: string): boolean { return store.retry(col); }
export function doMove(id: number, dir: string): boolean { return store.move(id, dir); }
export function doAddCard(title: string): boolean { return store.addCard(title); }
export function doSelect(id: number): boolean { return store.selectCard(id); }
export function doRename(title: string): boolean { return store.rename(title); }
export function doArchive(): boolean { return store.archive(); }
export function doToggle(itemId: number): boolean { return store.toggle(itemId); }
export function doAddItem(text: string): boolean { return store.addItem(text); }
export function doRestore(id: number): boolean { return store.restore(id); }
