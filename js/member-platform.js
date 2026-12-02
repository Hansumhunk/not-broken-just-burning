(() => {
  const service = window.NBJBMemberService;
  if (!service) return;

  const page = document.body.dataset.memberPage || '';
  const state = service.load();
  function applyMotion(preference) {
    document.body.dataset.memberMotion = preference === 'reduced' ? 'reduced' : 'system';
  }
  applyMotion(state.preferences?.motion);

  const memberRoutes = [
    ['dashboard', 'members.html', 'Dashboard'],
    ['lessons', 'member-lessons.html', 'Lessons'],
    ['path', 'member-path.html', 'My Path'],
    ['tools', 'member-tools.html', 'Toolbox'],
    ['work', 'member-work.html', 'My Work'],
    ['progress', 'member-progress.html', 'Progress'],
    ['library', 'member-library.html', 'Library'],
    ['watch', 'member-media.html', 'Watch · Soon'],
    ['store', 'member-store.html', 'Membership'],
    ['community', 'member-community.html', 'Circle · Soon'],
    ['profile', 'member-profile.html', 'Profile'],
    ['settings', 'member-settings.html', 'Settings'],
    ['feedback', 'member-feedback.html', 'Send Feedback']
  ];

  function status(message, target = document.querySelector('[data-member-status]')) {
    if (!target) return;
    target.textContent = message;
    window.setTimeout(() => {
      if (target.textContent === message) target.textContent = '';
    }, 3200);
  }

  function fillText(selector, value, fallback) {
    document.querySelectorAll(selector).forEach((node) => {
      node.textContent = value || fallback || '';
    });
  }

  function ensureMemberNav() {
    document.querySelectorAll('.member-subnav').forEach((nav) => {
      nav.replaceChildren();
      const primaryKeys = new Set(['dashboard', 'lessons', 'path', 'tools', 'work']);
      const compactKeys = new Set(['path', 'tools', 'work']);
      function makeLink(key, href, label) {
        const link = document.createElement('a');
        link.dataset.memberNav = key;
        link.href = href;
        link.textContent = label;
        return link;
      }

      // Keep the five daily destinations visible at desktop widths. On a
      // narrow screen, keep Dashboard and Lessons visible and put the other
      // three inside More, rather than forcing horizontal menu scrolling.
      memberRoutes.filter(([key]) => primaryKeys.has(key)).forEach(([key, href, label]) => {
        const link = makeLink(key, href, label);
        if (compactKeys.has(key)) link.classList.add('member-nav-compact-hide');
        nav.append(link);
      });

      const more = document.createElement('details');
      more.className = 'member-nav-more';
      const moreToggle = document.createElement('summary');
      moreToggle.textContent = 'More';
      moreToggle.setAttribute('aria-label', 'More Flamewalker pages and account actions');
      const menu = document.createElement('div');
      menu.className = 'member-nav-more-panel';

      // Mobile copies are visible only when the corresponding desktop link is
      // hidden. Both point to the same authenticated pages and active states.
      memberRoutes.filter(([key]) => compactKeys.has(key)).forEach(([key, href, label]) => {
        const link = makeLink(key, href, label);
        link.className = 'member-nav-mobile-duplicate';
        menu.append(link);
      });
      memberRoutes.filter(([key]) => !primaryKeys.has(key)).forEach(([key, href, label]) => {
        menu.append(makeLink(key, href, label));
      });

      const exit = document.createElement('a');
      exit.className = 'member-exit';
      exit.href = 'index.html';
      exit.textContent = 'Exit to site';
      menu.append(exit);

      // Exit to site is not a logout. Keep sign-out a distinct button,
      // reachable from the More menu on every signed-in page.
      const signOut = document.createElement('button');
      signOut.type = 'button';
      signOut.className = 'member-sign-out';
      signOut.textContent = 'Sign Out';
      signOut.setAttribute('aria-label', 'Sign out of Flamewalker');
      signOut.addEventListener('click', async () => {
        signOut.disabled = true;
        signOut.textContent = 'Signing out…';
        try {
          if (typeof window.NBJBAuth?.signOut !== 'function') throw new Error('Account sign-out unavailable.');
          const result = await window.NBJBAuth.signOut();
          if (result?.error) throw result.error;
          window.location.replace('member-auth.html');
        } catch (error) {
          signOut.disabled = false;
          signOut.textContent = 'Sign Out';
          status('Could not sign out. Please try again or open Account Access.');
        }
      });
      menu.append(signOut);
      more.append(moreToggle, menu);
      // Search and More share one compact right-aligned navigation group.
      // The search module adds its button immediately before More.
      const actions = document.createElement('div');
      actions.className = 'member-nav-actions';
      actions.append(more);
      nav.append(actions);

      more.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          more.open = false;
          moreToggle.focus();
        }
      });
      document.addEventListener('click', (event) => {
        if (more.open && !more.contains(event.target)) more.open = false;
      });
    });
  }

  function progressPercent(data = service.load()) {
    const weights = { 'not-started': 0, 'in-progress': 0.5, practicing: 1 };
    const values = service.stages.map((stage) => weights[data.journey.progress[stage]] ?? 0);
    const total = values.reduce((sum, value) => sum + value, 0);
    return Math.round((total / service.stages.length) * 100);
  }

  function renderCommon(data = service.load()) {
    if (data.storageUnavailable) { refreshStorageNotice(); return; }
    const name = data.profile.displayName;
    const values = data.journey.values || [];
    fillText('[data-member-name]', name, 'Flamewalker');
    fillText('[data-member-focus-preview]', data.journey.focus, 'Not chosen yet');
    fillText('[data-member-action-preview]', data.journey.nextAction, 'Choose one workable next step');
    fillText('[data-member-values-preview]', values.length ? values.join(' · ') : '', 'Choose the values that need attention');
    fillText('[data-member-last-tool]', data.journey.lastTool, 'No tool recorded yet');
    fillText('[data-member-progress-text]', `${progressPercent(data)}%`, '0%');

    document.querySelectorAll('[data-member-progress-bar]').forEach((bar) => {
      bar.style.width = `${progressPercent(data)}%`;
      bar.setAttribute('aria-valuenow', String(progressPercent(data)));
    });

    document.querySelectorAll('[data-member-nav]').forEach((link) => {
      const selected = link.dataset.memberNav === page ||
        (['start-here', 'framework', 'premium-lesson'].includes(page) && link.dataset.memberNav === 'lessons') ||
        (page === 'path-stage' && link.dataset.memberNav === 'path') ||
        (page === 'workshop' && link.dataset.memberNav === 'tools');
      link.classList.toggle('active', selected);
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const menuToggle = document.querySelector('.member-nav-more > summary');
    if (menuToggle) {
      const secondary = memberRoutes.slice(5).some(([key]) => key === page);
      menuToggle.classList.toggle('active', secondary);
    }
  }

  function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    const copied = document.execCommand('copy');
    helper.remove();
    return Promise.resolve(copied);
  }

  function formatDate(timestamp) {
    if (!timestamp) return 'No activity yet';
    return new Date(timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  }

  function repeatedPatternTerms(entries) {
    const stop = new Set(['this','that','with','from','have','what','when','where','which','were','been','they','them','their','then','than','into','about','because','could','would','should','there','here','just','really','very','more','some','same','also','still','only','does','did','doing','after','before','again','pattern','notice','noticed','verify','evidence','inference','summary']);
    const counts = new Map();
    entries.forEach((entry) => {
      const source = [entry.summary, entry.data?.repeat, entry.data?.event, entry.data?.changed].filter(Boolean).join(' ').toLowerCase();
      const words = new Set((source.match(/[a-z0-9']+/g) || []).filter((word) => word.length >= 4 && !stop.has(word)));
      words.forEach((word) => counts.set(word, (counts.get(word) || 0) + 1));
    });
    return [...counts.entries()].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
  }

  function renderProgressHistory() {
    const read = service.readState?.();
    if (read && !read.ok) {
      fillText('[data-activity-count]', 'Unavailable');
      fillText('[data-pattern-count]', 'Unavailable');
      fillText('[data-last-activity]', 'Unavailable');
      const history = document.querySelector('#member-history-list');
      if (history) history.textContent = service.archiveReadMessage();
      refreshStorageNotice();
      return;
    }
    const entries = read ? read.data.activity.entries : service.listEntries();
    const patternEntries = entries.filter(entry => entry.tool === 'Pattern Map');
    fillText('[data-activity-count]', String(entries.length), '0');
    fillText('[data-pattern-count]', String(patternEntries.length), '0');
    fillText('[data-last-activity]', entries[0] ? formatDate(entries[0].createdAt) : '', 'No saved activity yet');

    const history = document.querySelector('#member-history-list');
    if (history) {
      history.replaceChildren();
      if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'member-empty-state';
        empty.textContent = 'Nothing has been saved to member history on this device yet. Tool history appears only when you explicitly choose to save it.';
        history.appendChild(empty);
      } else {
        entries.slice(0, 20).forEach((entry) => {
          const card = document.createElement('article');
          card.className = 'member-history-card';
          const top = document.createElement('div');
          top.className = 'member-history-top';
          const tool = document.createElement('strong');
          tool.textContent = entry.tool;
          const date = document.createElement('span');
          date.textContent = formatDate(entry.createdAt);
          top.append(tool, date);
          const title = document.createElement('h3');
          title.textContent = entry.title || 'Saved reflection';
          const summary = document.createElement('p');
          summary.textContent = entry.summary || 'No summary saved.';
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'member-history-remove';
          remove.dataset.deleteEntry = entry.id;
          remove.textContent = 'Remove from this device';
          card.append(top, title, summary, remove);
          history.appendChild(card);
        });
      }
    }

    const review = document.querySelector('#pattern-longitudinal-review');
    if (review) {
      review.replaceChildren();
      const heading = document.createElement('h3');
      heading.textContent = patternEntries.length >= 5 ? 'Longitudinal review is ready.' : 'Build enough history to compare over time.';
      const body = document.createElement('p');
      if (!patternEntries.length) {
        body.textContent = 'Save Pattern Maps intentionally from the Pattern Map tool. Nothing is imported automatically.';
      } else if (patternEntries.length < 5) {
        body.textContent = `You have ${patternEntries.length} saved Pattern Map${patternEntries.length === 1 ? '' : 's'}. Five or more gives the review enough material to start showing repeated language across separate entries.`;
      } else {
        const terms = repeatedPatternTerms(patternEntries);
        body.textContent = terms.length
          ? `Across ${patternEntries.length} saved Pattern Maps, recurring language includes: ${terms.map(([term, count]) => `${term} (${count})`).join(', ')}.`
          : `Across ${patternEntries.length} saved Pattern Maps, no strong repeated terms meet the current transparent rule yet.`;
      }
      const caution = document.createElement('p');
      caution.className = 'member-insight-caution';
      caution.textContent = 'This is a language-frequency aid, not proof of motive, diagnosis, causation, or objective truth. Repetition is a prompt for better questions.';
      review.append(heading, body, caution);
    }
  }

  function entryText(entry) {
    const sections = [
      `NOT BROKEN JUST BURNING — ${entry.tool || 'SAVED WORK'}`,
      formatDate(entry.createdAt),
      '',
      entry.title || 'Saved reflection',
      '',
      typeof entry.data?.worksheet === 'string' ? entry.data.worksheet : (entry.summary || '(no summary saved)')
    ];
    if (entry.tags?.length) sections.push('', `TAGS: ${entry.tags.join(', ')}`);
    const details = Object.entries(entry.data || {}).filter(([key, value]) => key !== 'worksheet' && key !== 'journalEntries' && value !== '' && value !== null && value !== undefined);
    if (details.length) {
      sections.push('', 'SAVED DETAILS');
      details.forEach(([key, value]) => sections.push(`${key.replace(/[-_]/g, ' ').toUpperCase()}: ${Array.isArray(value) ? value.join(', ') : String(value)}`));
    }
    return sections.join('\n');
  }

  function renderMyWork() {
    const read = service.readState?.();
    if (read && !read.ok) {
      fillText('[data-work-total]', 'Unavailable');
      fillText('[data-work-tool]', 'Unavailable');
      const capacity = document.querySelector('#member-work-capacity');
      if (capacity) capacity.textContent = service.archiveReadMessage();
      const list = document.querySelector('#member-work-list');
      if (list) list.textContent = service.archiveReadMessage();
      refreshStorageNotice();
      return;
    }
    const allEntries = read ? read.data.activity.entries : service.listEntries();
    fillText('[data-work-total]', String(allEntries.length), '0');
    const capacity = document.querySelector('#member-work-capacity');
    if (capacity) capacity.textContent = allEntries.length + ' saved entries · limit for new saves: ' + service.MAX_ACTIVITY_ENTRIES + '. ' + (allEntries.length >= service.MAX_ACTIVITY_ENTRIES ? 'New saves are paused; copy or deliberately remove existing work before saving more. Existing entries stay intact.' : 'New saves do not automatically remove existing entries. Browser storage limits may still prevent a save.');
    document.querySelectorAll('[data-work-tool]').forEach((node) => {
      node.textContent = String(allEntries.filter(entry => !node.dataset.workTool || entry.tool === node.dataset.workTool).length);
    });

    const search = document.querySelector('#member-work-search');
    const filter = document.querySelector('#member-work-filter');
    const needle = (search?.value || '').trim().toLowerCase();
    const tool = filter?.value || '';
    const entries = allEntries.filter((entry) => {
      if (tool && entry.tool !== tool) return false;
      if (!needle) return true;
      const haystack = [entry.tool, entry.title, entry.summary, ...(entry.tags || []), ...Object.values(entry.data || {}).map((value) => String(value))].join(' ').toLowerCase();
      return haystack.includes(needle);
    });

    const list = document.querySelector('#member-work-list');
    if (!list) return;
    list.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'member-empty-state';
      empty.textContent = allEntries.length ? 'No saved work matches this search or filter.' : 'My Work is empty on this device. Reflections appear here only after you explicitly save them from a supported tool.';
      list.appendChild(empty);
      return;
    }

    entries.forEach((entry) => {
      const card = document.createElement('article');
      card.className = 'member-work-card';

      const top = document.createElement('div');
      top.className = 'member-history-top';
      const toolName = document.createElement('strong');
      toolName.textContent = entry.tool;
      const date = document.createElement('span');
      date.textContent = formatDate(entry.createdAt);
      top.append(toolName, date);

      const title = document.createElement('h3');
      title.textContent = entry.title || 'Saved reflection';
      const summary = document.createElement('p');
      summary.textContent = entry.summary || 'No summary saved.';
      card.append(top, title, summary);
      // Full guided worksheets live in data, not the 2,400-character card summary.
      const journal = ['Lesson Journal','Path Reflection'].includes(entry.tool) && Array.isArray(entry.data?.journalEntries)
        ? entry.data.journalEntries.filter(item=>item && typeof item.prompt==='string' &&
            typeof item.response==='string' && item.response.trim())
        : [];
      if(journal.length){
        const detail=document.createElement('details');
        detail.className='member-full-worksheet member-journal-detail';
        const trigger=document.createElement('summary');
        trigger.textContent='Read my reflection journal ('+journal.length+' answers)';
        const qa=document.createElement('dl');
        qa.className='member-journal-entries';
        journal.forEach((item,index)=>{
          const row=document.createElement('div');
          row.className='member-journal-entry';
          const prompt=document.createElement('dt');
          prompt.textContent=(index+1)+'. '+item.prompt;
          const answer=document.createElement('dd');
          answer.textContent=item.response;
          row.append(prompt,answer);
          qa.appendChild(row);
        });
        detail.append(trigger,qa);
        card.appendChild(detail);
      }else if(typeof entry.data?.worksheet === 'string'){
        const detail=document.createElement('details');
        detail.className='member-full-worksheet';
        const trigger=document.createElement('summary');
        trigger.textContent='Open full completed worksheet';
        const paper=document.createElement('pre');
        paper.className='member-full-worksheet-paper';
        paper.textContent=entry.data.worksheet;
        detail.append(trigger,paper);
        card.appendChild(detail);
      }


      if (entry.tags?.length) {
        const tags = document.createElement('div');
        tags.className = 'member-work-tags';
        entry.tags.forEach((tag) => {
          const chip = document.createElement('span');
          chip.textContent = tag;
          tags.appendChild(chip);
        });
        card.appendChild(tags);
      }

      const detailEntries = Object.entries(entry.data || {}).filter(([key, value]) => key !== 'worksheet' && key !== 'journalEntries' && value !== '' && value !== null && value !== undefined);
      if (detailEntries.length) {
        const details = document.createElement('details');
        details.className = 'member-work-details';
        const detailsSummary = document.createElement('summary');
        detailsSummary.textContent = 'View saved details';
        const detailList = document.createElement('dl');
        detailEntries.forEach(([key, value]) => {
          const row = document.createElement('div');
          const dt = document.createElement('dt');
          dt.textContent = key.replace(/[-_]/g, ' ');
          const dd = document.createElement('dd');
          dd.textContent = Array.isArray(value) ? value.join(', ') : String(value);
          row.append(dt, dd);
          detailList.appendChild(row);
        });
        details.append(detailsSummary, detailList);
        card.appendChild(details);
      }

      const actions = document.createElement('div');
      actions.className = 'member-actions';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'button button-ghost';
      copy.dataset.copyEntry = entry.id;
      copy.textContent = 'Copy Entry';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'member-history-remove';
      remove.dataset.deleteEntry = entry.id;
      remove.textContent = 'Remove from this device';
      actions.append(copy, remove);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  // Dashboard quick action.
  const quickAction = document.querySelector('#member-quick-action');
  if (quickAction) quickAction.value = state.journey.nextAction || '';
  document.querySelector('#save-quick-action')?.addEventListener('click', () => {
    const result = service.update({ journey: { nextAction: quickAction?.value.trim() || '' } });
    if (result.ok) renderCommon(result.data);
    status(result.ok ? 'Next honest action saved on this device.' : service.archiveSaveMessage(result));
  });

  document.querySelectorAll('[data-set-focus]').forEach((button) => {
    button.addEventListener('click', () => {
      const focus = button.dataset.setFocus || '';
      const result = service.setFocus(focus);
      if (result.ok) renderCommon(result.data);
      if (result.ok) paintFocus(result.data);
      status(result.ok ? `${focus} is now your current focus.` : service.archiveSaveMessage(result));
    });
  });

  function paintFocus(data = service.load()) {
    const deepDive = document.querySelector('#member-focus-deep-dive');
    let deepDiveHref = '';
    document.querySelectorAll('[data-focus-card]').forEach((card) => {
      const current = card.dataset.focusCard === data.journey.focus;
      card.classList.toggle('is-focus', current);
      if (current) {
        deepDiveHref = card.querySelector('a[href^="member-path-stage.html"]')?.getAttribute('href') || '';
      }
      const button = card.querySelector('[data-set-focus]');
      if (button) button.textContent = current ? 'Current focus' : 'Set as my focus';
    });
    if (deepDive) {
      deepDive.hidden = !deepDiveHref;
      if (deepDiveHref) deepDive.href = deepDiveHref;
    }
  }

  document.querySelectorAll('[data-stage-progress]').forEach((select) => {
    const stage = select.dataset.stageProgress;
    if (stage) select.value = state.journey.progress[stage] || 'not-started';
    select.addEventListener('change', () => {
      const result = service.setStageProgress(stage, select.value);
      if (result.ok) renderCommon(result.data);
      status(result.ok ? 'Path progress updated on this device.' : service.archiveSaveMessage(result));
    });
  });

  document.querySelectorAll('[data-member-tool]').forEach((link) => {
    link.addEventListener('click', () => service.noteTool(link.dataset.memberTool || ''));
  });

  const profileName = document.querySelector('#profile-name');
  const profileAbout = document.querySelector('#profile-about');
  const profileVisibility = document.querySelector('#profile-visibility');
  if (profileName) profileName.value = state.profile.displayName || '';
  if (profileAbout) profileAbout.value = state.profile.about || '';
  if (profileVisibility) profileVisibility.value = state.profile.visibility || 'private';

  document.querySelector('#save-profile')?.addEventListener('click', () => {
    const result = service.update({
      profile: {
        displayName: profileName?.value.trim() || '',
        about: profileAbout?.value.trim() || '',
        visibility: profileVisibility?.value || 'private'
      }
    });
    if (result.ok) renderCommon(result.data);
    status(result.ok ? 'Profile saved on this device.' : service.archiveSaveMessage(result));
  });

  const onboardingName = document.querySelector('#onboarding-name');
  const onboardingFocus = document.querySelector('#onboarding-focus');
  const onboardingAction = document.querySelector('#onboarding-action');
  const onboardingValues = Array.from(document.querySelectorAll('[data-onboarding-value]'));
  if (onboardingName) onboardingName.value = state.profile.displayName || '';
  if (onboardingFocus) onboardingFocus.value = state.journey.focus || '';
  if (onboardingAction) onboardingAction.value = state.journey.nextAction || '';
  onboardingValues.forEach((box) => { box.checked = state.journey.values.includes(box.value); });

  const onboardingSaveStatus = document.querySelector('#onboarding-save-status');
  document.querySelector('#complete-onboarding')?.addEventListener('click', () => {
    const values = onboardingValues.filter((box) => box.checked).map((box) => box.value);
    const chosenFocus = onboardingFocus?.value || '';
    const focus = service.stages.includes(chosenFocus) ? chosenFocus : '';
    const current = service.load();
    if (current.storageUnavailable) {
      if (onboardingSaveStatus) { onboardingSaveStatus.hidden = false; onboardingSaveStatus.textContent = service.archiveReadMessage(); }
      return;
    }
    const progress = { ...current.journey.progress };
    if (focus && progress[focus] === 'not-started') progress[focus] = 'in-progress';

    // Commit the optional setup and its initial Path state in one device-local
    // write. Never advance as if it succeeded when browser storage is blocked.
    const result = service.update({
      profile: { displayName: onboardingName?.value.trim() || '' },
      journey: {
        focus,
        nextAction: onboardingAction?.value.trim() || '',
        values,
        progress,
        onboardingComplete: true
      }
    });
    if (!result.ok) {
      if (onboardingSaveStatus) {
        onboardingSaveStatus.hidden = false;
        onboardingSaveStatus.textContent = 'We could not save your choices on this device. Nothing was uploaded. Check browser storage and try again, or skip setup to begin the free lesson.';
      }
      return;
    }
    if (onboardingSaveStatus) {
      onboardingSaveStatus.hidden = true;
      onboardingSaveStatus.textContent = '';
    }
    window.location.href = 'member-start-here.html';
  });

  const syncNext = document.querySelector('#setting-sync-next');
  const memberUpdates = document.querySelector('#setting-member-updates');
  const motion = document.querySelector('#setting-motion');
  if (syncNext) syncNext.checked = Boolean(state.preferences.syncNextActionLater);
  if (memberUpdates) memberUpdates.checked = Boolean(state.preferences.memberUpdatesLater);
  if (motion) motion.value = state.preferences.motion || 'system';

  document.querySelector('#save-member-settings')?.addEventListener('click', () => {
    const result = service.update({
      preferences: {
        syncNextActionLater: Boolean(syncNext?.checked),
        memberUpdatesLater: Boolean(memberUpdates?.checked),
        motion: motion?.value || 'system'
      }
    });
    if (result.ok) applyMotion(motion?.value);
    status(result.ok ? 'Preferences saved on this device.' : service.archiveSaveMessage(result));
  });

  document.querySelector('#export-member-data')?.addEventListener('click', async () => {
    if (!window.confirm('Copy private local member data to the clipboard? Anyone who can access the clipboard may see it.')) return;
    try {
      const json = service.exportJson();
      const copied = await copyText(json);
      status(copied ? 'Device-local member data copied as JSON.' : 'Copy failed.');
    } catch (_) {
      refreshStorageNotice();
      status(service.archiveReadMessage());
    }
  });

  document.querySelector('#copy-member-work')?.addEventListener('click', async () => {
    const read = service.readState?.();
    if (read && !read.ok) { refreshStorageNotice(); return status(service.archiveReadMessage()); }
    const entries = read ? read.data.activity.entries : service.listEntries();
    if (!entries.length) return status('There is no saved work on this device yet.');
    if (!window.confirm('Copy private saved reflections to the clipboard? Anyone with clipboard access may see them.')) return;
    const copied = await copyText(JSON.stringify(entries, null, 2));
    status(copied ? 'Saved work data copied.' : 'Copy failed.');
  });

  document.querySelector('#member-work-search')?.addEventListener('input', renderMyWork);
  document.querySelector('#member-work-filter')?.addEventListener('change', renderMyWork);

  document.querySelector('#clear-member-activity')?.addEventListener('click', () => {
    if (!window.confirm('Clear saved tool history from the active archive? Profile and Path progress remain. Previous-version recovery data is separate.')) return;
    const result = service.clearActivity();
    status(result.ok ? 'Saved tool history cleared from this device.' : service.archiveSaveMessage(result));
    renderProgressHistory();
    renderMyWork();
  });

  document.addEventListener('click', async (event) => {
    const copyButton = event.target.closest('[data-copy-entry]');
    if (copyButton) {
      const read = service.readState?.();
      if (read && !read.ok) { refreshStorageNotice(); return status(service.archiveReadMessage()); }
      const entry = (read ? read.data.activity.entries : service.listEntries()).find((item) => item.id === copyButton.dataset.copyEntry);
      if (!entry) return status('That saved entry could not be found.');
      const copied = await copyText(entryText(entry));
      return status(copied ? 'Saved entry copied.' : 'Copy failed.');
    }

    const deleteButton = event.target.closest('[data-delete-entry]');
    if (!deleteButton) return;
    if (!window.confirm('Remove this saved reflection from the active archive? Any retained previous-version recovery record is separate and is not edited by this action.')) return;
    const result = service.removeEntry(deleteButton.dataset.deleteEntry || '');
    if (!result.ok) return status('Could not remove this reflection. Keep or copy any draft, close other NBJB tabs if needed, and retry.');
    renderProgressHistory();
    renderMyWork();
    status('Reflection removed from My Work on this device. Your separately saved Dashboard next action was not changed.');
  });

  document.querySelector('#clear-member-device')?.addEventListener('click', () => {
    if (!window.confirm('Clear the current account profile, progress, saved member history and retained previous-version recovery records from this device? This cannot be undone here.')) return;
    const cleared = service.reset();
    status(cleared ? 'Member data cleared from this device.' : 'Your browser blocked clearing local data.');
    if (cleared) window.setTimeout(() => { window.location.href = 'member-onboarding.html'; }, 500);
  });

  let archiveNotice;
  let archiveNoticeText;
  let activateArchiveButton;
  let previousArchiveButton;
  let archiveNoticeStatus;
  function refreshStorageNotice() {
    if (!service.readState || !document.querySelector('main')) return;
    const read = service.readState();
    const recoveryPage = page === 'work' || page === 'settings';
    if (!archiveNotice) {
      archiveNotice = document.createElement('section');
      archiveNotice.id = 'member-storage-safety';
      archiveNotice.className = 'section-shell member-panel';
      archiveNotice.setAttribute('aria-label', 'Device-local storage safety');
      archiveNoticeText = document.createElement('p');
      archiveNoticeText.setAttribute('role', 'status');
      archiveNoticeText.setAttribute('aria-live', 'polite');
      activateArchiveButton = document.createElement('button');
      activateArchiveButton.type = 'button';
      activateArchiveButton.className = 'button button-primary';
      activateArchiveButton.textContent = 'Activate protected storage';
      previousArchiveButton = document.createElement('button');
      previousArchiveButton.type = 'button';
      previousArchiveButton.className = 'button button-ghost';
      previousArchiveButton.textContent = 'Copy previous-version recovery data';
      archiveNoticeStatus = document.createElement('p');
      archiveNoticeStatus.setAttribute('role', 'status');
      archiveNoticeStatus.setAttribute('aria-live', 'polite');
      archiveNotice.append(archiveNoticeText, activateArchiveButton, previousArchiveButton, archiveNoticeStatus);
      document.querySelector('main').prepend(archiveNotice);
      activateArchiveButton.addEventListener('click', async () => {
        if (!window.confirm('Keep or copy unsaved drafts and close other NBJB tabs first. Copy your existing saved work into protected local storage? The older copy stays on this device for recovery. Later changes in obsolete tabs are not automatically merged.')) return;
        const ready = await service.prepareWrite();
        const result = ready ? service.activateProtectedArchive() : {ok:false,reason:'coordination'};
        refreshStorageNotice();
        archiveNoticeStatus.textContent = result.ok
          ? 'Protected storage is active. Your previous-version data has not been deleted. You can continue saving without reloading this page.'
          : service.archiveSaveMessage(result);
      });
      previousArchiveButton.addEventListener('click', async () => {
        if (!window.confirm('Copy previous-version local recovery data to your clipboard? It may contain private reflections and may differ from current saved work. This does not merge or restore anything.')) return;
        try {
          const recovery = service.exportPreviousJson();
          archiveNoticeStatus.textContent = recovery === null ? 'No previous-version recovery record exists for this account on this device.'
            : await copyText(recovery) ? 'Previous-version recovery data copied. Keep it private; it has not been merged.' : 'Recovery copy failed.';
        } catch (_) {
          archiveNoticeStatus.textContent = 'Previous-version data is unavailable. No recovery copy was made. Do not clear browser data.';
        }
      });
    }
    archiveNotice.hidden = read.ok && !read.requiresActivation && !read.readOnly && !recoveryPage;
    archiveNoticeText.textContent = !read.ok ? service.archiveReadMessage() :
      read.readOnly ? 'Protected storage is in read-only recovery mode. Copy saved work if needed; new saves, edits and deletion are paused. Keep or copy your drafts.' :
      read.requiresActivation ? 'Existing saved work is readable. To protect new saves from obsolete NBJB tabs, keep or copy your draft, close other NBJB tabs and activate protected storage. This copies existing work without deleting the old record.' :
      'Saved work remains on this device. Obsolete tabs may still change previous-version data; close them before continuing. If you used an old tab after activating protection, copy the previous-version recovery data separately. Nothing is merged automatically. Removing an active entry does not erase a retained previous-version copy; Clear Member Data removes both records.';
    activateArchiveButton.hidden = !read.ok || !read.requiresActivation || read.readOnly;
    previousArchiveButton.hidden = !recoveryPage && !read.requiresActivation;
  }

  if (service.readState) {
    window.addEventListener?.('storage', event => {
      if (event.key === null || event.key === service.KEY || event.key === service.KEY.replace('nbjb.member.v3.', 'nbjb.member.v2.')) refreshStorageNotice();
    });
    window.addEventListener?.('focus', refreshStorageNotice);
    refreshStorageNotice();
  }

  ensureMemberNav();
  renderCommon(state);
  paintFocus(state);
  if (page === 'progress') renderProgressHistory();
  if (page === 'work') renderMyWork();
})();
