import { ipcMain } from 'electron';
import type { AppService } from './service';
import { errorMessage } from './service';
import type { DesktopIntegration } from './desktop';
import type { MediaState } from '../shared/types';

export function registerIpc(service: AppService, desktop: DesktopIntegration): void {
  const handle = (channel: string, fn: (...args: any[]) => any): void => {
    ipcMain.handle(channel, async (_event, ...args: any[]) => {
      try {
        const data = await fn(...args);
        return { ok: true, data };
      } catch (err) {
        return { ok: false, error: { message: errorMessage(err), code: (err as any)?.code } };
      }
    });
  };

  handle('app:bootstrap', () => service.bootstrap());
  handle('auth:login', (input) => service.login(input));
  handle('auth:register', (input) => service.register(input));
  handle('auth:logout', () => service.logout());
  handle('auth:validate', () => service.validateSession());

  handle('content:home', (opts) => service.getHome(opts));
  handle('content:categories', () => service.getCategories());
  handle('content:catalog', (params) => service.getCatalog(params));
  handle('content:search', (params) => service.search(params));
  handle('content:mangaFeed', (opts) => service.getMangaFeed(opts));
  handle('content:searchManga', (params) => service.searchManga(params));
  handle('content:manga', (id) => service.getManga(id));
  handle('content:mangaChapters', (mangaId) => service.getMangaChapters(mangaId));
  handle('content:mangaChapter', (mangaId, chapterId) => service.getMangaChapter(mangaId, chapterId));
  handle('content:updates', (opts) => service.getUpdates(opts));
  handle('content:markUpdatesSeen', (mangaId) => service.markUpdatesSeen(mangaId));
  handle('manga:prefetchPages', (urls) => service.prefetchMangaPages(urls));
  handle('content:searchHistory', () => service.getSearchHistory());
  handle('content:clearSearchHistory', () => service.clearSearchHistory());
  handle('content:anime', (id) => service.getAnime(id));
  handle('content:episodes', (params) => service.getEpisodes(params));
  handle('content:stream', (params) => service.getStream(params));

  handle('user:toggleFavorite', (animeId) => service.toggleFavorite(animeId));
  handle('user:favorites', () => service.getFavorites());
  handle('user:history', () => service.getHistory());
  handle('user:removeHistory', (episodeId) => service.removeHistory(episodeId));
  handle('user:clearHistory', () => service.clearHistory());
  handle('user:saveProgress', (input) => service.saveProgress(input));
  handle('user:setEpisodeWatched', (input, watched) => service.setEpisodeWatched(input, watched));
  handle('user:setEpisodesWatched', (inputs, watched) => service.setEpisodesWatched(inputs, watched));
  handle('user:mangaFavorites', () => service.getMangaFavorites());
  handle('user:toggleMangaFavorite', (card) => service.toggleMangaFavorite(card));
  handle('user:mangaProgress', (mangaId) => service.getMangaProgress(mangaId));
  handle('user:mangaProgressList', () => service.getMangaProgressList());
  handle('user:saveMangaProgress', (input) => service.saveMangaProgress(input));
  handle('user:mangaHistory', () => service.getMangaHistory());
  handle('user:removeMangaHistory', (mangaId, chapterId) => service.removeMangaHistory(mangaId, chapterId));
  handle('user:mangaReadChapters', (mangaId) => service.getMangaReadChapters(mangaId));
  handle('user:setMangaChapterRead', (mangaId, chapterId, read, meta) => service.setMangaChapterRead(mangaId, chapterId, read, meta));
  handle('user:animeIntros', () => service.getAnimeIntros());
  handle('user:setAnimeIntro', (animeId, range) => service.setAnimeIntro(animeId, range));
  handle('user:saveContentPref', (animeId, pref) => service.saveContentPref(animeId, pref));
  handle('user:exportBackup', (filePath) => service.exportBackup(filePath));
  handle('user:importBackup', (filePath) => service.importBackup(filePath));
  handle('user:listBackups', () => service.listBackups());
  handle('user:createBackupNow', () => service.createBackupNow());

  handle('downloads:get', () => service.getDownloads());
  handle('downloads:start', (input) => service.startDownload(input));
  handle('downloads:cancel', (episodeId) => service.cancelDownload(episodeId));
  handle('downloads:retry', (episodeId) => service.retryDownload(episodeId));
  handle('downloads:remove', (episodeId) => service.removeDownload(episodeId));

  handle('storage:get', () => service.getStorageUsage());
  handle('storage:clear', (category) => service.clearStorage(category));

  handle('players:list', () => service.getExternalPlayers());
  handle('players:open', (input) => service.openExternalPlayer(input));

  handle('subtitle:pickLocal', () => service.probeLocalSubtitle());

  handle('settings:get', () => service.getSettings());
  handle('settings:update', (patch) => service.updateSettings(patch));
  handle('settings:reset', () => service.resetSettings());

  handle('system:setAutostart', (enabled) => service.setAutostart(enabled));
  handle('system:clearCache', () => service.clearCache());
  handle('system:openExternal', (url) => service.openExternal(url));
  handle('system:openDataFolder', () => service.openDataFolder());
  handle('system:copyText', (text) => service.copyText(text));
  handle('system:checkUpdates', () => service.checkForUpdates());
  handle('system:getUpdateInstallState', () => service.getUpdateInstallState());
  handle('system:installUpdate', () => service.startUpdateInstall());

  handle('app:openMiniPlayer', (input) => desktop.openMiniPlayer(input));
  handle('app:closeMiniPlayer', () => desktop.closeMiniPlayer());
  handle('app:showMainWindow', () => desktop.showMainWindow());
  handle('app:showNotification', (input) => desktop.showNotification(input));

  // O estado de mídia precisa saber qual janela (principal ou mini player) é a dona.
  ipcMain.handle('media:updateState', async (event, state: MediaState | null) => {
    try {
      desktop.setMediaState(event.sender, state ?? null);
      return { ok: true, data: null };
    } catch (err) {
      return { ok: false, error: { message: errorMessage(err), code: (err as any)?.code } };
    }
  });

  service.onDownloadsChanged((items) => desktop.broadcast('app:downloads-changed', items));
}
