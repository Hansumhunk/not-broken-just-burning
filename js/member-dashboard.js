(() => {
  const service = window.NBJBMemberService;
  const entitlements = window.NBJBEntitlements;
  if (!service) return;

  const toolRoutes = Object.freeze({
    'The Forge': 'member-workshop.html#forge-tool',
    'Flame Check-In': 'member-workshop.html#checkin-tool',
    'Pattern Map': 'member-workshop.html#pattern-tool',
    'Boundary Builder': 'member-workshop.html#boundary-builder',
    'One Stone': 'member-workshop.html#one-stone',
    'Six Sacred Questions': 'member-workshop.html#six-question-tool',
    'Start Here': 'member-start-here.html',
    'Lesson Reflection': 'member-work.html'
  });

  const pathRoutes = Object.freeze({
    'Fire Reclamation': 'member-path-stage.html?stage=fire-reclamation',
    "The Guardian's Path": 'member-path-stage.html?stage=guardian',
    'Sacred Mirror Work': 'member-path-stage.html?stage=sacred-mirror',
    'Masculine Restoration': 'member-path-stage.html?stage=masculine-restoration',
    'Voice of Fire': 'member-path-stage.html?stage=voice-of-fire',
    'Circle of the Flame': 'member-path-stage.html?stage=circle-of-flame'
  });

  const outcomeLabels = Object.freeze({
    improved: 'Improved',
    mixed: 'Mixed',
    unchanged: 'Unchanged',
    harder: 'Harder',
    'still-unfolding': 'Still unfolding'
  });

  function formatDate(timestamp) {
    if (!timestamp) return 'No activity recorded yet';
    try {
      return new Date(timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    } catch (error) {
      return 'Activity recorded';
    }
  }

  function setText(selector, value) {
    const node = document.querySelector(selector);
    if (node) node.textContent = value;
  }

  function setHidden(selector, hidden) {
    const node = document.querySelector(selector);
    if (node) node.hidden = Boolean(hidden);
  }

  function isFirstRun(state, entries, entitlementState) {
    // A member actively reading the protected curriculum is returning to
    // their journey, even if they haven't completed optional Path onboarding.
    // Only server-confirmed paid access permits consulting the protected
    // reading bookmark; a forged browser tier never grants access.
    const verifiedPaid = entitlementState?.tier === 'paid' &&
      entitlementState?.source === 'server';
    const hasReadingHistory = verifiedPaid &&
      Boolean(window.NBJBLearningContinuity?.get?.());
    return !hasReadingHistory
      && !state.journey.onboardingComplete
      && !state.journey.focus
      && !state.journey.nextAction
      && !state.journey.lastTool
      && !entries.length;
  }

  function renderContinue(state) {
    const link = document.querySelector('[data-dashboard-continue-link]');
    if (!link) return;
    const tool = state.journey.lastTool || '';
    const href = toolRoutes[tool] || 'member-tools.html';
    link.href = href;
    link.textContent = tool ? `Continue ${tool}` : 'Choose a tool';
    setText('[data-dashboard-continue-tool]', tool || 'No tool started yet');
    setText('[data-dashboard-continue-time]', tool ? formatDate(state.journey.lastVisited) : 'Use the Toolbox when a specific problem needs a specific tool.');
  }

  function renderReading(entitlementState) {
    const title = document.querySelector('[data-dashboard-reading-name]');
    const description = document.querySelector('[data-dashboard-reading-state]');
    const link = document.querySelector('[data-dashboard-reading-link]');
    if (!title || !description || !link) return;
    // Do not trust browser-edited local metadata as an entitlement. The
    // protected lesson endpoint performs the authoritative check on access.
    const paid = entitlementState?.tier === 'paid' && entitlementState?.source === 'server';
    const position = paid ? window.NBJBLearningContinuity?.get?.() : null;
    if (position) {
      title.textContent = position.title;
      description.textContent = 'Section ' + position.section + ' of ' + position.total +
        ' · Reading position saved on this device.';
      link.href = 'member-premium-lesson.html?lesson=' +
        encodeURIComponent(position.slug) + '&section=' + position.section;
      link.textContent = 'Resume this lesson →';
    } else if (paid) {
      title.textContent = 'Begin a guided Flamewalker+ lesson';
      description.textContent = 'Explore the published curriculum and choose what matters now.';
      link.href = 'member-lessons.html';
      link.textContent = 'Browse my lessons →';
    } else {
      title.textContent = 'Start Here · Facts, Feelings, Control';
      description.textContent = 'Begin with the free foundation, then explore the five-step framework.';
      link.href = 'member-start-here.html';
      link.textContent = 'Start the free lesson →';
    }
  }

  function renderNextAction(state) {
    const action = String(state.journey?.nextAction || '').trim();
    // The next action is entered by the member. The compass intentionally
    // avoids the private saved journal or exercise response bodies.
    setText('[data-dashboard-action-title]', action ? 'Your chosen next move' : 'One action I can control');
    setText('[data-dashboard-action-state]', action || 'No next action saved yet. You can name one below.');
  }

  function renderFocus(state) {
    const focus = state.journey.focus || '';
    const link = document.querySelector('[data-dashboard-focus-link]');
    setText('[data-dashboard-focus-name]', focus || 'Choose a current Path focus');
    const progress = focus ? (state.journey.progress?.[focus] || 'not-started') : '';
    const labels = {
      'not-started': 'Not started',
      'in-progress': 'In progress',
      practicing: 'Practicing'
    };
    setText('[data-dashboard-focus-state]', focus ? (labels[progress] || 'In progress') : 'No focus selected yet');
    if (link) {
      link.href = focus ? (pathRoutes[focus] || 'member-path.html') : 'member-path.html';
      link.textContent = focus ? 'Open this Path stage' : 'Choose my focus';
    }
  }

  function safeMeta(entry) {
    const themes = Array.isArray(entry.meta?.themes) && entry.meta.themes.length
      ? entry.meta.themes.slice(0, 3)
      : (Array.isArray(entry.tags) ? entry.tags.slice(0, 3) : []);
    return {
      tool: entry.tool || 'Saved work',
      createdAt: entry.createdAt || null,
      themes,
      outcome: outcomeLabels[entry.meta?.outcome] || ''
    };
  }

  function renderRecentWork(entries) {
    const list = document.querySelector('[data-dashboard-recent-list]');
    if (!list) return;
    list.replaceChildren();

    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'member-dashboard-empty';
      empty.textContent = 'Nothing has been deliberately saved yet. Using a tool does not add it to My Work unless you explicitly choose Save to My Work.';
      list.appendChild(empty);
      return;
    }

    entries.slice(0, 4).forEach((entry) => {
      const meta = safeMeta(entry);
      const item = document.createElement('article');
      item.className = 'member-dashboard-recent-item';

      const top = document.createElement('div');
      const tool = document.createElement('strong');
      tool.textContent = meta.tool;
      const date = document.createElement('span');
      date.textContent = formatDate(meta.createdAt);
      top.append(tool, date);

      const detail = document.createElement('p');
      const parts = [];
      if (meta.themes.length) parts.push(meta.themes.join(' · '));
      if (meta.outcome) parts.push(meta.outcome);
      detail.textContent = parts.length ? parts.join(' · ') : 'Saved without comparison metadata.';

      item.append(top, detail);
      list.appendChild(item);
    });
  }

  function latestReview(state) {
    const records = Object.entries(state.review?.periodic || {})
      .map(([days, record]) => ({ days: Number(days), ...record }))
      .filter((record) => record.savedAt)
      .sort((a, b) => Number(b.savedAt) - Number(a.savedAt));
    return records[0] || null;
  }

  function renderPaidDepth(state, entries, isPaid) {
    setHidden('[data-dashboard-paid-depth]', !isPaid);
    setHidden('[data-dashboard-free-depth]', isPaid);

    if (!isPaid) return;

    const lens = state.review?.patternLens || {};
    setText('[data-dashboard-lens-statement]', lens.statement || 'No Pattern Lens saved yet.');
    setText('[data-dashboard-lens-date]', lens.updatedAt ? `Updated ${formatDate(lens.updatedAt)}` : 'Create a member-authored lens in Progress when a question deserves comparison.');

    const review = latestReview(state);
    if (review) {
      setText('[data-dashboard-review-window]', `${review.days}-day Flame Review`);
      setText('[data-dashboard-review-takeaway]', review.takeaway || 'A review was saved without a takeaway.');
      setText('[data-dashboard-review-date]', `Saved ${formatDate(review.savedAt)}`);
    } else {
      setText('[data-dashboard-review-window]', 'Flame Review');
      setText('[data-dashboard-review-takeaway]', 'No saved review takeaway yet.');
      setText('[data-dashboard-review-date]', 'Use Progress after you have enough deliberately saved work to review.');
    }

    const active = entries
      .filter((entry) => ['One Stone', 'Boundary Builder'].includes(entry.tool))
      .filter((entry) => entry.meta?.followUpStatus === 'active');

    setText('[data-dashboard-followup-count]', String(active.length));
    const followup = document.querySelector('[data-dashboard-followup-list]');
    if (followup) {
      followup.replaceChildren();
      if (!active.length) {
        const p = document.createElement('p');
        p.className = 'member-dashboard-empty';
        p.textContent = 'No active One Stone or Boundary follow-up is marked right now.';
        followup.appendChild(p);
      } else {
        active.slice(0, 3).forEach((entry) => {
          const meta = safeMeta(entry);
          const p = document.createElement('p');
          const themes = meta.themes.length ? ` · ${meta.themes.join(' · ')}` : '';
          p.textContent = `${meta.tool} · ${formatDate(meta.createdAt)}${themes}`;
          followup.appendChild(p);
        });
      }
    }
  }

  function renderLearning(state, isPaid) {
    const focus = state.journey.focus || '';
    const title = document.querySelector('[data-dashboard-learning-title]');
    const copy = document.querySelector('[data-dashboard-learning-copy]');
    const link = document.querySelector('[data-dashboard-learning-link]');
    if (!title || !copy || !link) return;

    if (isPaid) {
      title.textContent = focus ? `Go deeper with ${focus}` : 'Continue the deeper member library';
      copy.textContent = '44 published guided lessons and workbooks are available across six Flamewalker+ tracks. Videos are not included.';
      link.href = 'member-lessons.html';
      link.textContent = 'Browse My Lessons';
      return;
    }

    title.textContent = 'Start Here · Facts, Feelings, Control';
    copy.textContent = focus
      ? `Use the first free lesson to ground what is happening before you go deeper into ${focus}.`
      : 'Use the first free lesson to understand NBJB, separate facts from feelings, and name one thing you can actually control next.';
    link.href = 'member-start-here.html';
    link.textContent = 'Open Start Here';
  }

  function renderFirstRun(state, entries, entitlementState) {
    const firstRun = isFirstRun(state, entries, entitlementState);
    setHidden('[data-dashboard-first-run]', !firstRun);
    setHidden('[data-dashboard-returning]', firstRun);
  }

  function render() {
    const state = service.load();
    if (state.storageUnavailable) {
      setHidden('[data-dashboard-first-run]', true);
      setHidden('[data-dashboard-returning]', true);
      setText('[data-dashboard-saved-count]', 'Unavailable');
      return; // Persistent storage notice is rendered by member-platform.
    }
    const entries = state.activity?.entries || service.listEntries();
    const entitlementState = entitlements?.load?.() || { tier: 'free' };
    const isPaid = entitlements?.hasTier?.('paid', entitlementState) || false;

    renderFirstRun(state, entries, entitlementState);
    renderReading(entitlementState);
    renderNextAction(state);
    renderContinue(state);
    renderFocus(state);
    renderRecentWork(entries);
    renderPaidDepth(state, entries, isPaid);
    renderLearning(state, isPaid);

    setText('[data-dashboard-saved-count]', String(entries.length));
  }

  document.querySelector('#save-quick-action')?.addEventListener('click', () => {
    window.setTimeout(render, 0);
  });

  window.addEventListener('pageshow', render);
  // Refresh the first-run versus returning view after a genuine entitlement
  // refresh, without requiring the member to revisit the page manually.
  window.addEventListener('nbjb:entitlements', render);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render, { once: true });
  } else {
    render();
  }
})();