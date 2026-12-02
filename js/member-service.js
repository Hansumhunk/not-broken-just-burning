(() => {
  // v3 is an isolated storage namespace, not a destructive schema migration.
  const KEY_BASE = 'nbjb.member.v3';
  const PREVIOUS_KEY_BASE = 'nbjb.member.v2';
  const LEGACY_KEY_BASE = 'nbjb.member.v1';

  function currentUserId() {
    return window.NBJBAuth?.user?.id || '';
  }

  function scopedKey(base) {
    const userId = currentUserId();
    return userId ? `${base}.${userId}` : `${base}.anonymous`;
  }
  const MAX_ACTIVITY_ENTRIES = 75;

  const stages = [
    'Fire Reclamation',
    "The Guardian's Path",
    'Sacred Mirror Work',
    'Masculine Restoration',
    'Voice of Fire',
    'Circle of the Flame'
  ];

  const emptyProgress = () => Object.fromEntries(stages.map((stage) => [stage, 'not-started']));

  const defaults = () => ({
    version: 2,
    profile: {
      displayName: '',
      about: '',
      visibility: 'private'
    },
    journey: {
      focus: '',
      nextAction: '',
      values: [],
      progress: emptyProgress(),
      onboardingComplete: false,
      lastTool: '',
      lastVisited: '',
      updatedAt: null
    },
    preferences: {
      syncNextActionLater: false,
      memberUpdatesLater: false,
      motion: 'system'
    },
    activity: {
      entries: []
    },
    review: {
      patternLens: {
        statement: '',
        hypothesis: '',
        entryRelations: {},
        updatedAt: null
      },
      periodic: {}
    }
  });

  function merge(base, patch) {
    const patchEntries = patch?.activity?.entries;
    const patchLensRelations = patch?.review?.patternLens?.entryRelations;
    return {
      ...base,
      ...patch,
      profile: { ...base.profile, ...(patch?.profile || {}) },
      journey: {
        ...base.journey,
        ...(patch?.journey || {}),
        progress: { ...base.journey.progress, ...(patch?.journey?.progress || {}) }
      },
      preferences: { ...base.preferences, ...(patch?.preferences || {}) },
      activity: {
        ...base.activity,
        ...(patch?.activity || {}),
        entries: Array.isArray(patchEntries) ? patchEntries : base.activity.entries
      },
      review: {
        ...base.review,
        ...(patch?.review || {}),
        patternLens: {
          ...base.review.patternLens,
          ...(patch?.review?.patternLens || {}),
          entryRelations: patchLensRelations && typeof patchLensRelations === 'object'
            ? patchLensRelations
            : base.review.patternLens.entryRelations
        },
        periodic: {
          ...base.review.periodic,
          ...(patch?.review?.periodic || {})
        }
      }
    };
  }

  // Read-only recovery never persists a default or migrated snapshot.
  // A mutation must start from a readable, account-bound snapshot.
  const snapshots = new WeakMap();

  // Synchronous callers may write only while this document holds the browser's
  // exclusive account-scoped Web Lock. Other tabs remain readable and fail
  // closed on writes. Never use a localStorage check/set as a lock substitute.
  let writer = null;
  let writing = false;

  function releaseWriter() {
    const prior = writer;
    writer = null;
    if (prior) {
      prior.active = false;
      prior.release?.();
    }
  }

  // Optional release-controlled, read-only recovery mode. It is not a remote
  // kill switch for scripts already running in other documents.
  const recoveryReadOnly = () => window.NBJBMemberStorageReadOnly === true;

  function prepareWrite() {
    const key = scopedKey(KEY_BASE);
    if (recoveryReadOnly()) { releaseWriter(); return Promise.resolve(false); }
    if (window.document?.visibilityState === 'hidden' || !window.navigator?.locks?.request) {
      releaseWriter();
      return Promise.resolve(false);
    }
    if (writer?.key === key) return writer.ready;
    releaseWriter();
    const attempt = { key, active: false, release: null, ready: null };
    writer = attempt;
    attempt.ready = new Promise(resolve => {
      try {
        Promise.resolve(window.navigator.locks.request('nbjb:member-write:' + key,
          { mode: 'exclusive', ifAvailable: true }, lock => {
            if (!lock || writer !== attempt || scopedKey(KEY_BASE) !== key ||
                window.document?.visibilityState === 'hidden') {
              if (writer === attempt) writer = null;
              resolve(false);
              return;
            }
            return new Promise(release => {
              attempt.release = release;
              attempt.active = true;
              resolve(true);
            });
          })).catch(() => {
            if (writer === attempt) writer = null;
            resolve(false);
          });
      } catch (_) {
        if (writer === attempt) writer = null;
        resolve(false);
      }
    });
    return attempt.ready;
  }

  function writerReady(key = scopedKey(KEY_BASE)) {
    if (recoveryReadOnly()) { releaseWriter(); return false; }
    if (writer?.active && writer.key === key &&
        key === scopedKey(KEY_BASE) && window.document?.visibilityState !== 'hidden' && !writing) return true;
    // Acquisition is asynchronous; a caller must retry instead of pretending
    // the write succeeded while another page owns the lock.
    void prepareWrite();
    return false;
  }

  function coordinationFailure(data) {
    return { ok: false, reason: 'coordination', data,
      error: new Error('Exclusive member write access is unavailable') };
  }

  window.addEventListener?.('pagehide', releaseWriter);
  window.addEventListener?.('pageshow', () => { void prepareWrite(); });
  window.addEventListener?.('focus', () => { void prepareWrite(); });
  window.document?.addEventListener?.('visibilitychange', () => {
    if (window.document.visibilityState === 'hidden') releaseWriter();
    else void prepareWrite();
  });
  window.NBJBAuth?.onChange?.(() => {
    if (writer?.key !== scopedKey(KEY_BASE)) {
      releaseWriter();
      void prepareWrite();
    }
  });
  const objectRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  function decodeRecord(raw, label) {
    const value = JSON.parse(raw);
    if (!objectRecord(value)) throw new Error(label + ' cannot be read safely');
    return value;
  }

  function migrateLegacy(legacy) {
    const data = defaults();
    data.profile.displayName = legacy.name || '';
    data.journey.focus = legacy.focus || '';
    data.journey.nextAction = legacy.action || '';
    data.journey.values = Array.isArray(legacy.values) ? legacy.values : [];
    data.journey.onboardingComplete = Boolean(data.profile.displayName || data.journey.focus || data.journey.nextAction || data.journey.values.length);
    data.journey.updatedAt = Date.now();
    return data;
  }

  function loadForArchiveMutation() {
    const key = scopedKey(KEY_BASE);
    const previousKey = scopedKey(PREVIOUS_KEY_BASE);
    const legacyKey = scopedKey(LEGACY_KEY_BASE);
    const raw = localStorage.getItem(key);
    let previousRaw = null;
    let legacyRaw = null;
    let data;
    if (raw === null) {
      previousRaw = localStorage.getItem(previousKey);
      if (previousRaw !== null) {
        const previous = decodeRecord(previousRaw, 'Previous member state');
        if (!Array.isArray(previous.activity?.entries)) throw new Error('Previous archive cannot be read safely');
        data = merge(defaults(), previous);
      } else {
        legacyRaw = localStorage.getItem(legacyKey);
        data = legacyRaw === null ? defaults() : migrateLegacy(decodeRecord(legacyRaw, 'Legacy member state'));
      }
    } else {
      const current = decodeRecord(raw, 'Member state');
      if (!Array.isArray(current.activity?.entries)) throw new Error('Saved archive cannot be read safely');
      data = merge(defaults(), current);
    }
    if (key !== scopedKey(KEY_BASE)) throw new Error('Member account changed');
    const requiresActivation = raw === null && (previousRaw !== null || legacyRaw !== null);
    snapshots.set(data, { key, previousKey, legacyKey, raw, previousRaw, legacyRaw, requiresActivation, before: JSON.parse(JSON.stringify(data)) });
    return data;
  }

  function readState() {
    try {
      const data = loadForArchiveMutation();
      const snapshot = snapshots.get(data);
      return { ok: true, data, requiresActivation: snapshot.requiresActivation, protectedArchive: snapshot.raw !== null, readOnly: recoveryReadOnly() };
    } catch (error) {
      return storageFailure(error);
    }
  }

  function load() {
    void prepareWrite();
    const result = readState();
    // Keep existing read-only display callers compatible; the flag is never
    // serialized or accepted by save(). Archive UI must distinguish failure.
    return result.ok ? result.data : { ...defaults(), storageUnavailable: true };
  }

  function archiveReadMessage() {
    return 'Saved work is temporarily unavailable. This is not an empty archive. Keep or copy any unsaved draft, check browser storage, and retry. Do not clear browser data to fix this.';
  }

  function storageFailure(error, data) {
    return { ok: false, reason: 'storage', error, data };
  }

  function save(data, source = data) {
    return persist(data, source, false);
  }

  function activateProtectedArchive() {
    if (!currentUserId()) return coordinationFailure();
    try {
      const data = loadForArchiveMutation();
      const snapshot = snapshots.get(data);
      if (!snapshot.requiresActivation) return { ok: true, data, alreadyActive: true };
      // This is an explicit user-authorized copy, never a background migration.
      return persist(data, data, true);
    } catch (error) { return storageFailure(error); }
  }

  function persist(data, source, allowActivation) {
    const snapshot = snapshots.get(source);
    if (!snapshot) return { ok: false, reason: 'conflict', error: new Error('No readable member snapshot') };
    if (recoveryReadOnly()) return { ok: false, reason: 'read-only', data: snapshot.before };
    if (snapshot.requiresActivation && !allowActivation) return { ok: false, reason: 'upgrade', data: snapshot.before };
    if (!writerReady(snapshot.key)) return coordinationFailure(snapshot.before);
    const normalized = merge(defaults(), data);
    normalized.journey.updatedAt = Date.now();
    writing = true;
    try {
      // The exclusive browser lock serializes participating documents. The
      // raw comparison additionally rejects stale public save snapshots.
      if (snapshot.key !== scopedKey(KEY_BASE) ||
          localStorage.getItem(snapshot.key) !== snapshot.raw ||
          (snapshot.raw === null && (localStorage.getItem(snapshot.previousKey) !== snapshot.previousRaw ||
            (snapshot.previousRaw === null && localStorage.getItem(snapshot.legacyKey) !== snapshot.legacyRaw)))) {
        return { ok: false, reason: 'conflict', data: snapshot.before };
      }
      localStorage.setItem(snapshot.key, JSON.stringify(normalized));
      return { ok: true, data: normalized };
    } catch (error) {
      return storageFailure(error, snapshot.before);
    } finally {
      writing = false;
    }
  }

  function guardedMutation(fn) {
    return (...args) => {
      try { return fn(...args); }
      catch (error) { return storageFailure(error); }
    };
  }

  function update(patch) {
    const current = loadForArchiveMutation();
    return save(merge(current, patch), current);
  }

  function setFocus(focus) {
    const data = loadForArchiveMutation();
    data.journey.focus = stages.includes(focus) ? focus : '';
    if (data.journey.focus && data.journey.progress[data.journey.focus] === 'not-started') {
      data.journey.progress[data.journey.focus] = 'in-progress';
    }
    return save(data);
  }

  function setStageProgress(stage, state) {
    const allowed = ['not-started', 'in-progress', 'practicing'];
    const data = loadForArchiveMutation();
    if (stages.includes(stage) && allowed.includes(state)) data.journey.progress[stage] = state;
    return save(data);
  }

  function noteTool(tool) {
    const data = loadForArchiveMutation();
    data.journey.lastTool = tool || '';
    data.journey.lastVisited = tool ? Date.now() : data.journey.lastVisited;
    return save(data);
  }

  function normalizeMeta(meta = {}) {
    const themes = Array.isArray(meta.themes)
      ? [...new Set(meta.themes.map((theme) => String(theme).trim()).filter(Boolean))].slice(0, 6)
      : [];
    const allowedOutcomes = ['', 'improved', 'mixed', 'unchanged', 'harder', 'still-unfolding'];
    const allowedFollowUps = ['', 'active', 'completed', 'changed', 'abandoned', 'no-longer-relevant'];
    const outcome = allowedOutcomes.includes(String(meta.outcome || '')) ? String(meta.outcome || '') : '';
    const followUpStatus = allowedFollowUps.includes(String(meta.followUpStatus || '')) ? String(meta.followUpStatus || '') : '';
    return {
      themes,
      context: String(meta.context || '').trim().slice(0, 1200),
      outcome,
      helped: String(meta.helped || '').trim().slice(0, 1200),
      changed: String(meta.changed || '').trim().slice(0, 1200),
      followUpStatus,
      followUpNote: String(meta.followUpNote || '').trim().slice(0, 1200)
    };
  }

  function archiveSaveMessage(result) {
    if (result?.reason === 'read-only') return 'Protected storage is in read-only recovery mode. Your saved work can be copied, but changes are paused. Keep or copy your draft.';
    if (result?.reason === 'upgrade') return 'Your older saved work is available for reading. Copy or keep your draft, close older NBJB tabs, and use Activate protected storage before saving again.';
    if (result?.reason === 'coordination') {
      return 'Saving is unavailable in this tab. Keep or copy your draft, close other NBJB tabs or return to the active tab, and try again. A browser supporting secure Web Locks is required for safe saving.';
    }
    if (result?.reason === 'conflict') return 'Saved work changed before this save. Keep or copy your draft, reload the page and try again.';
    return result?.reason === 'capacity'
      ? 'My Work has reached its 75-entry limit. Your existing work is unchanged. Copy this draft or review My Work and deliberately remove an entry before trying again.'
      : 'This device could not save your work. Copy your draft before leaving and try again when browser storage is available.';
  }

  function recordToolEntry(tool, payload = {}, options = {}) {
    let previous;
    try { previous = loadForArchiveMutation(); }
    catch (error) { return { ok: false, reason: 'storage', error }; }
    if (recoveryReadOnly()) return { ok: false, reason: 'read-only', data: previous };
    if (previous.activity.entries.length >= MAX_ACTIVITY_ENTRIES) {
      return { ok: false, reason: 'capacity', data: previous };
    }
    const data = merge(defaults(), previous);
    const now = Date.now();
    const meta = normalizeMeta(payload.meta || {});
    const entry = {
      id: `${String(tool || 'tool').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${now}-${Math.random().toString(36).slice(2, 8)}`,
      tool: tool || 'Member Tool',
      createdAt: now,
      updatedAt: now,
      title: String(payload.title || '').slice(0, 160),
      summary: String(payload.summary || '').slice(0, 2400),
      tags: meta.themes.length
        ? meta.themes
        : (Array.isArray(payload.tags) ? payload.tags.slice(0, 12).map((tag) => String(tag).slice(0, 60)) : []),
      meta,
      data: payload.data && typeof payload.data === 'object' ? payload.data : {}
    };
    data.activity.entries = [entry, ...previous.activity.entries];
    data.journey.lastTool = entry.tool;
    data.journey.lastVisited = now;
    // First Flame: keep the explicit Start Here reflection and optional
    // next Dashboard action in one verified device-local write.
    const firstAction = tool === 'Start Here' ? String(options?.nextAction || '').trim().slice(0, 500) : '';
    if (firstAction) data.journey.nextAction = firstAction;
    const result = save(data, previous);
    return result.ok ? { ...result, entry } : { ...result, data: previous, reason: result.reason || 'storage' };
  }

  function listEntries(tool = '') {
    const entries = load().activity.entries || [];
    return tool ? entries.filter((entry) => entry.tool === tool) : entries;
  }

  function updateEntry(id, patch = {}) {
    const data = loadForArchiveMutation();
    const index = (data.activity.entries || []).findIndex((entry) => entry.id === id);
    if (index < 0) return { ok: false, data, error: new Error('Entry not found') };
    const current = data.activity.entries[index];
    data.activity.entries[index] = {
      ...current,
      ...patch,
      updatedAt: Date.now(),
      tags: Array.isArray(patch.tags) ? patch.tags.slice(0, 12).map((tag) => String(tag).slice(0, 60)) : current.tags,
      meta: patch.meta ? normalizeMeta(patch.meta) : normalizeMeta(current.meta || { themes: current.tags || [] }),
      data: patch.data && typeof patch.data === 'object' ? patch.data : current.data
    };
    return save(data);
  }

  function updateEntryMeta(id, metaPatch = {}) {
    const data = loadForArchiveMutation();
    const index = (data.activity.entries || []).findIndex((entry) => entry.id === id);
    if (index < 0) return { ok: false, data, error: new Error('Entry not found') };
    const current = data.activity.entries[index];
    const currentMeta = normalizeMeta(current.meta || { themes: current.tags || [] });
    const nextMeta = normalizeMeta({ ...currentMeta, ...metaPatch });
    data.activity.entries[index] = {
      ...current,
      updatedAt: Date.now(),
      tags: nextMeta.themes,
      meta: nextMeta
    };
    return save(data);
  }

  function normalizeLensRelation(value) {
    const allowed = ['', 'supports', 'challenges', 'exception', 'unclear'];
    const relation = String(value || '');
    return allowed.includes(relation) ? relation : '';
  }

  function setPatternLens(patch = {}) {
    const data = loadForArchiveMutation();
    const current = data.review.patternLens || defaults().review.patternLens;
    const entryRelations = { ...(current.entryRelations || {}) };
    if (patch.entryRelations && typeof patch.entryRelations === 'object') {
      Object.entries(patch.entryRelations).forEach(([entryId, relation]) => {
        const normalized = normalizeLensRelation(relation);
        if (normalized) entryRelations[entryId] = normalized;
        else delete entryRelations[entryId];
      });
    }
    data.review.patternLens = {
      statement: String(patch.statement ?? current.statement ?? '').trim().slice(0, 300),
      hypothesis: String(patch.hypothesis ?? current.hypothesis ?? '').trim().slice(0, 1200),
      entryRelations,
      updatedAt: Date.now()
    };
    return save(data);
  }

  function setPatternLensRelation(entryId, relation) {
    const data = loadForArchiveMutation();
    if (!(data.activity.entries || []).some((entry) => entry.id === entryId)) {
      return { ok: false, data, error: new Error('Entry not found') };
    }
    const normalized = normalizeLensRelation(relation);
    const relations = { ...(data.review.patternLens?.entryRelations || {}) };
    if (normalized) relations[entryId] = normalized;
    else delete relations[entryId];
    data.review.patternLens = {
      ...(data.review.patternLens || defaults().review.patternLens),
      entryRelations: relations,
      updatedAt: Date.now()
    };
    return save(data);
  }

  function clearPatternLens() {
    const data = loadForArchiveMutation();
    data.review.patternLens = defaults().review.patternLens;
    return save(data);
  }

  function savePeriodicReview(days, takeaway, nextAction) {
    const allowed = [7, 30, 90];
    const period = allowed.includes(Number(days)) ? Number(days) : 30;
    const data = loadForArchiveMutation();
    data.review.periodic[String(period)] = {
      takeaway: String(takeaway || '').trim().slice(0, 1600),
      nextAction: String(nextAction || '').trim().slice(0, 600),
      savedAt: Date.now()
    };
    if (String(nextAction || '').trim()) data.journey.nextAction = String(nextAction).trim().slice(0, 600);
    return save(data);
  }

  function getPeriodicReview(days) {
    const period = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
    return load().review.periodic?.[String(period)] || { takeaway: '', nextAction: '', savedAt: null };
  }

  function removeEntry(id) {
    let previous;
    try { previous = loadForArchiveMutation(); }
    catch (error) { return { ok: false, reason: 'storage', error }; }
    if (!previous.activity.entries.some(entry => entry.id === id)) return { ok: false, reason: 'not-found', data: previous };
    const data = merge(defaults(), previous);
    data.review.patternLens.entryRelations = { ...previous.review.patternLens.entryRelations };
    data.activity.entries = (data.activity.entries || []).filter((entry) => entry.id !== id);
    if (data.review.patternLens?.entryRelations) delete data.review.patternLens.entryRelations[id];
    const result = save(data, previous);
    return result.ok ? result : { ...result, data: previous, reason: result.reason || 'storage' };
  }

  function clearActivity() {
    const data = loadForArchiveMutation();
    data.activity.entries = [];
    if (data.review.patternLens) data.review.patternLens.entryRelations = {};
    return save(data);
  }

  function reset() {
    const id = currentUserId();
    if (!id || !writerReady()) return false;
    writing = true;
    try {
      // Collect first: removing storage entries shifts the numeric key index.
      const exact = new Set([scopedKey(KEY_BASE), scopedKey(PREVIOUS_KEY_BASE), scopedKey(LEGACY_KEY_BASE),
        'nbjb.plus.lesson-progress.v1.' + id, 'nbjb.plus.last-learning.v1.' + id]);
      const prefixes = ['nbjb.plus.reading-position.v1.' + id + '.', 'nbjb.plus.editorial-review.v1.' + id + '.'];
      const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
      for (const key of exact) localStorage.removeItem(key);
      for (const key of keys) if (key && prefixes.some(prefix => key.startsWith(prefix))) localStorage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    } finally {
      writing = false;
    }
  }

  function exportJson() {
    // Never export a fabricated default when the current record is unreadable.
    return JSON.stringify(loadForArchiveMutation(), null, 2);
  }

  function exportPreviousJson() {
    if (!currentUserId()) throw new Error('Member account required');
    const previousKey = scopedKey(PREVIOUS_KEY_BASE);
    const legacyKey = scopedKey(LEGACY_KEY_BASE);
    const previous = localStorage.getItem(previousKey);
    const legacy = localStorage.getItem(legacyKey);
    if (previousKey !== scopedKey(PREVIOUS_KEY_BASE)) throw new Error('Member account changed');
    if (previous === null && legacy === null) return null;
    // Recovery copy includes raw old records even if malformed; no implicit merge.
    return JSON.stringify({ format: 'nbjb.previous-local-recovery.v1', previous, legacy }, null, 2);
  }

  window.NBJBMemberService = {
    get KEY(){ return scopedKey(KEY_BASE); },
    stages,
    MAX_ACTIVITY_ENTRIES,
    archiveSaveMessage,
    archiveReadMessage,
    readState,
    activateProtectedArchive,
    exportPreviousJson,
    prepareWrite,
    defaults,
    load,
    save,
    update: guardedMutation(update),
    setFocus: guardedMutation(setFocus),
    setStageProgress: guardedMutation(setStageProgress),
    noteTool: guardedMutation(noteTool),
    recordToolEntry,
    listEntries,
    updateEntry: guardedMutation(updateEntry),
    updateEntryMeta: guardedMutation(updateEntryMeta),
    setPatternLens: guardedMutation(setPatternLens),
    setPatternLensRelation: guardedMutation(setPatternLensRelation),
    clearPatternLens: guardedMutation(clearPatternLens),
    savePeriodicReview: guardedMutation(savePeriodicReview),
    getPeriodicReview,
    removeEntry,
    clearActivity: guardedMutation(clearActivity),
    reset,
    exportJson
  };
  void prepareWrite();
})();