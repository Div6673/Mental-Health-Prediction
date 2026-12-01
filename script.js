/* =========================================================
   MindPulse – front-end logic
   Sections:
   1. Configuration & field definitions (mirrors the FastAPI model)
   2. DOM references & state
   3. Navigation (mobile menu, scroll effects, active link)
   4. Toasts
   5. Validation
   6. Multi-step form
   7. API communication
   8. Results
   9. Init
   ========================================================= */
(() => {
  'use strict';

  /* ---------- 1. Configuration & field definitions ---------- */

  const CONFIG = {
    API_BASE: 'https://mental-health-prediction-ki9j.onrender.com',
    PREDICT_PATH: '/predict',
    TIMEOUT_MS: 30000,
    SCORE_MIN: 1,
    SCORE_MAX: 10,
  };

  /**
   * One entry per field of the backend's `StudentData` Pydantic model.
   * Keys MUST match the JSON field names the API expects.
   *   kind: 'int' | 'float' | 'choice'
   */
  const FIELDS = {
    age:                     { label: 'Age',                       kind: 'int',   min: 10, max: 100, step: 1 },
    gender:                  { label: 'Gender',                    kind: 'choice' },
    country:                 { label: 'Country',                   kind: 'choice' },
    academic_level:          { label: 'Academic level',            kind: 'choice' },
    most_used_platform:      { label: 'Most-used platform',        kind: 'choice' },
    purpose_of_use:          { label: 'Purpose of use',            kind: 'choice' },
    avg_daily_usage_hours:   { label: 'Average daily usage',       kind: 'float', min: 0, max: 24, unit: 'h' },
    daily_unlocks:           { label: 'Daily phone unlocks',       kind: 'int',   min: 0 },
    study_hours:             { label: 'Study hours',               kind: 'float', min: 0, max: 24, unit: 'h' },
    physical_activity_hours: { label: 'Physical activity hours',   kind: 'float', min: 0, max: 24, unit: 'h' },
    sleep_hours_per_night:   { label: 'Sleep hours per night',     kind: 'float', min: 0, max: 24, unit: 'h' },
    stress_level:            { label: 'Stress level',              kind: 'choice' },
  };

  /** Which fields belong to which step (step 5 is the review screen). */
  const STEPS = [
    { title: 'About you',     fields: ['age', 'gender', 'country', 'academic_level'] },
    { title: 'Social media',  fields: ['most_used_platform', 'purpose_of_use', 'avg_daily_usage_hours', 'daily_unlocks'] },
    { title: 'Daily routine', fields: ['study_hours', 'physical_activity_hours', 'sleep_hours_per_night'] },
    { title: 'Stress',        fields: ['stress_level'] },
    { title: 'Review',        fields: [] },
  ];
  const LAST_STEP = STEPS.length;

  /* ---------- 2. DOM references & state ---------- */

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const form = $('#assessForm');
  const stepEls = $$('.step', form);
  const prevBtn = $('#prevBtn');
  const nextBtn = $('#nextBtn');
  const submitBtn = $('#submitBtn');
  const resetBtn = $('#resetBtn');
  const formError = $('#formError');
  const loadingEl = $('#loading');
  const assessCard = $('#assessCard');
  const resultCard = $('#resultCard');
  const progressFill = $('#progressFill');
  const progressBar = $('#progressBar');
  const progressLabel = $('#progressLabel');
  const progressTitle = $('#progressTitle');
  const stepperItems = $$('#stepper li');

  const state = { currentStep: 1, isSubmitting: false };

  /* ---------- 3. Navigation ---------- */

  function initNavigation() {
    const header = $('.site-header');
    const toggle = $('#navToggle');
    const links = $('#navLinks');

    const setMenu = (open) => {
      links.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };

    toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
    // Close the menu after choosing a link, or by pressing Escape
    links.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') { setMenu(false); toggle.focus(); }
    });

    // Shadow under the header once the page scrolls
    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Highlight the nav link for the section currently in view
    const navAnchors = $$('a', links);
    const sections = navAnchors.map((a) => $(a.getAttribute('href'))).filter(Boolean);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          navAnchors.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${entry.target.id}`));
        });
      }, { rootMargin: '-45% 0px -50% 0px' });
      sections.forEach((s) => observer.observe(s));
    }
  }

  /* ---------- 4. Toasts ---------- */

  function showToast(message, type = 'success', duration = 5500) {
    const region = $('#toastRegion');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    if (type === 'error') toast.setAttribute('role', 'alert');

    const text = document.createElement('p');
    text.textContent = message;               // textContent: safe against HTML injection
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss notification');
    close.innerHTML = '&times;';

    const dismiss = () => {
      toast.classList.add('leaving');
      toast.addEventListener('animationend', () => toast.remove(), { once: true });
    };
    close.addEventListener('click', dismiss);
    toast.append(text, close);
    region.appendChild(toast);
    setTimeout(dismiss, duration);
  }

  /* ---------- 5. Validation ---------- */

  /** Read the current raw value of a field (radio, select or input). */
  function getRawValue(name) {
    const el = form.elements[name];
    if (!el) return '';
    if (el instanceof RadioNodeList) return el.value;     // '' when nothing is selected
    return el.value.trim();
  }

  /** Returns an error message for one field, or '' when valid. Mirrors Pydantic rules. */
  function validateField(name) {
    const rules = FIELDS[name];
    const raw = getRawValue(name);

    if (raw === '') {
      return rules.kind === 'choice' ? 'Please choose an option.' : 'This field is required.';
    }
    if (rules.kind === 'choice') return '';

    const value = Number(raw);
    if (!Number.isFinite(value)) return 'Please enter a valid number.';
    if (rules.kind === 'int' && !Number.isInteger(value)) return 'Please enter a whole number (no decimals).';
    if (rules.min !== undefined && value < rules.min) return `Value must be ${rules.min} or more.`;
    if (rules.max !== undefined && value > rules.max) return `Value must be ${rules.max} or less.`;
    return '';
  }

  function setFieldError(name, message) {
    const wrapper = form.querySelector(`[data-field="${name}"]`);
    const errorEl = $(`#${name}-error`);
    if (!wrapper || !errorEl) return;
    errorEl.textContent = message;
    wrapper.classList.toggle('has-error', Boolean(message));
    const control = form.elements[name];
    const target = control instanceof RadioNodeList ? control[0] : control;
    if (target) target.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  /** Validate every field in a step; show messages; return true if all valid. */
  function validateStep(stepNumber) {
    let firstInvalid = null;
    STEPS[stepNumber - 1].fields.forEach((name) => {
      const message = validateField(name);
      setFieldError(name, message);
      if (message && !firstInvalid) firstInvalid = name;
    });
    if (firstInvalid) focusField(firstInvalid);
    return !firstInvalid;
  }

  function focusField(name) {
    const control = form.elements[name];
    const target = control instanceof RadioNodeList ? control[0] : control;
    if (target) target.focus({ preventScroll: false });
  }

  /** Give instant feedback while typing, but only once a field has shown an error. */
  function initLiveValidation() {
    form.addEventListener('input', (e) => {
      const name = e.target.name;
      if (!FIELDS[name]) return;
      const wrapper = form.querySelector(`[data-field="${name}"]`);
      if (wrapper && wrapper.classList.contains('has-error')) setFieldError(name, validateField(name));
      hideFormError();
    });
    form.addEventListener('change', (e) => {
      const name = e.target.name;
      if (FIELDS[name]) setFieldError(name, validateField(name));
    });
    // Validate number boxes when the user leaves them
    form.addEventListener('focusout', (e) => {
      const name = e.target.name;
      if (FIELDS[name] && e.target.type === 'number' && e.target.value !== '') setFieldError(name, validateField(name));
    });
  }

  /* ---------- 6. Multi-step form ---------- */

  function goToStep(target, { scroll = true, focus = true } = {}) {
    const direction = target >= state.currentStep ? 'slide-forward' : 'slide-back';
    state.currentStep = target;

    stepEls.forEach((el) => {
      const active = Number(el.dataset.step) === target;
      el.hidden = !active;
      el.classList.remove('is-active', 'slide-forward', 'slide-back');
      if (active) {
        el.classList.add('is-active', direction);
      }
    });

    if (target === LAST_STEP) renderReview();
    hideFormError();
    updateProgress();
    updateButtons();

    // Move focus to the new step heading so screen-reader and keyboard users land in the right place
    const heading = $('h3', stepEls[target - 1]);
    if (heading && focus) heading.focus({ preventScroll: true });
    if (scroll) assessCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateProgress() {
    const pct = (state.currentStep / LAST_STEP) * 100;
    progressFill.style.width = `${pct}%`;
    progressBar.setAttribute('aria-valuenow', String(state.currentStep));
    progressBar.setAttribute('aria-valuetext', `Step ${state.currentStep} of ${LAST_STEP}: ${STEPS[state.currentStep - 1].title}`);
    progressLabel.textContent = `Step ${state.currentStep} of ${LAST_STEP}`;
    progressTitle.textContent = STEPS[state.currentStep - 1].title;
    stepperItems.forEach((li, i) => {
      li.classList.toggle('active', i + 1 === state.currentStep);
      li.classList.toggle('done', i + 1 < state.currentStep);
    });
  }

  function updateButtons() {
    const isFirst = state.currentStep === 1;
    const isLast = state.currentStep === LAST_STEP;
    prevBtn.disabled = isFirst || state.isSubmitting;
    nextBtn.hidden = isLast;
    submitBtn.hidden = !isLast;
    submitBtn.disabled = state.isSubmitting;
  }

  /** Fill the review step with a readable summary of the answers. */
  function renderReview() {
    const list = $('#reviewList');
    list.replaceChildren();
    Object.keys(FIELDS).forEach((name) => {
      const rules = FIELDS[name];
      let display = getRawValue(name);
      if (rules.unit && display !== '') display = `${Number(display)} ${rules.unit}`;
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = rules.label;
      dd.textContent = display || '—';
      row.append(dt, dd);
      list.appendChild(row);
    });
  }

  function handleNext() {
    if (!validateStep(state.currentStep)) return;
    goToStep(Math.min(state.currentStep + 1, LAST_STEP));
  }

  function handlePrev() {
    goToStep(Math.max(state.currentStep - 1, 1));
  }

  function resetAssessment({ announce = true } = {}) {
    form.reset();
    Object.keys(FIELDS).forEach((name) => setFieldError(name, ''));
    hideFormError();
    resultCard.hidden = true;
    assessCard.hidden = false;
    goToStep(1, { scroll: false });
    if (announce) showToast('Assessment reset. You can start fresh.', 'info');
  }

  function showFormError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }
  function hideFormError() {
    formError.hidden = true;
    formError.textContent = '';
  }

  /* ---------- 7. API communication ---------- */

  /** Build the JSON body exactly as the Pydantic `StudentData` model expects. */
  function buildPayload() {
    const payload = {};
    Object.entries(FIELDS).forEach(([name, rules]) => {
      const raw = getRawValue(name);
      payload[name] = rules.kind === 'choice' ? raw : Number(raw);
    });
    return payload;
  }

  /** Turn FastAPI's 422 `detail` array into friendly messages and attach them to fields. */
  function handleValidationErrors(detail) {
    const messages = [];
    let earliestStep = LAST_STEP;
    let firstField = null;

    (Array.isArray(detail) ? detail : []).forEach((issue) => {
      const field = Array.isArray(issue.loc) ? issue.loc[issue.loc.length - 1] : null;
      const known = field && FIELDS[field];
      const label = known ? FIELDS[field].label : (field || 'Input');
      const text = `${label}: ${issue.msg || 'invalid value'}`;
      messages.push(text);
      if (known) {
        setFieldError(field, issue.msg || 'Invalid value.');
        const stepIndex = STEPS.findIndex((s) => s.fields.includes(field)) + 1;
        if (stepIndex && stepIndex < earliestStep) { earliestStep = stepIndex; firstField = field; }
      }
    });

    if (firstField) {
      goToStep(earliestStep, { scroll: false });
      focusField(firstField);
    }
    const summary = messages.length ? messages.join('\n') : 'The server rejected some of your answers.';
    if (!firstField) showFormError(summary);
    showToast('Some answers need fixing. Please check the highlighted fields.', 'error');
  }

  async function requestPrediction(payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONFIG.TIMEOUT_MS);
    try {
      return await fetch(CONFIG.API_BASE + CONFIG.PREDICT_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  function setLoading(isLoading) {
    state.isSubmitting = isLoading;
    loadingEl.hidden = !isLoading;
    assessCard.setAttribute('aria-busy', String(isLoading));
    submitBtn.classList.toggle('is-loading', isLoading);
    $('.btn-label', submitBtn).textContent = isLoading ? 'Analysing…' : 'Get my result';
    updateButtons();
    resetBtn.disabled = isLoading;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (state.isSubmitting) return;

    // Re-validate every step so nothing invalid is ever sent
    for (let step = 1; step < LAST_STEP; step += 1) {
      if (!STEPS[step - 1].fields.every((name) => validateField(name) === '')) {
        goToStep(step, { scroll: false });
        validateStep(step);
        showToast('Please complete the highlighted questions first.', 'error');
        return;
      }
    }

    hideFormError();
    setLoading(true);

    try {
      const response = await requestPrediction(buildPayload());

      if (response.ok) {
        const data = await response.json();
        const score = data.predicted_mental_health_score;
        if (typeof score !== 'number' || !Number.isFinite(score)) {
          throw new Error('UNEXPECTED_RESPONSE');
        }
        showResult(score);
        showToast('Your result is ready.', 'success');
        setApiStatus(true);
        return;
      }

      // Non-2xx responses
      let body = null;
      try { body = await response.json(); } catch (_) { /* body was not JSON */ }

      if (response.status === 422) {
        handleValidationErrors(body && body.detail);
      } else if (response.status === 405) {
        showFormError('The server does not accept POST requests at /predict. In main.py, change @app.get("/predict") to @app.post("/predict").');
        showToast('Server rejected the request method (405).', 'error');
      } else if (response.status >= 500) {
        showFormError('The server hit an error while making the prediction (500). Check the FastAPI terminal for the traceback, then try again.');
        showToast('Server error. Please try again shortly.', 'error');
      } else {
        showFormError(`Unexpected response from the server (HTTP ${response.status}).`);
        showToast(`Request failed (HTTP ${response.status}).`, 'error');
      }
    } catch (error) {
      if (error.name === 'AbortError') {
        showFormError('The server took too long to respond. Please try again.');
        showToast('Request timed out.', 'error');
      } else if (error.message === 'UNEXPECTED_RESPONSE') {
        showFormError('The server replied, but the response was not in the expected format (predicted_mental_health_score).');
        showToast('Unexpected response from server.', 'error');
      } else {
        // fetch() rejects with a TypeError on network failure / CORS block
        showFormError(`Could not reach the prediction service at ${CONFIG.API_BASE}. Make sure the FastAPI server is running (uvicorn main:app --reload) and try again.`);
        showToast('Network error: cannot reach the server.', 'error');
        setApiStatus(false);
      }
    } finally {
      setLoading(false);
    }
  }

  /** Ping the API root so the page can show whether the backend is running. */
  async function checkApiStatus() {
    try {
      await fetch(CONFIG.API_BASE + '/', { method: 'GET' });   // any HTTP reply means the server is up
      setApiStatus(true);
    } catch (_) {
      setApiStatus(false);
    }
  }

  function setApiStatus(online) {
    const el = $('#apiStatus');
    el.classList.toggle('online', online);
    el.classList.toggle('offline', !online);
    $('#apiStatusText').textContent = online
      ? 'Prediction service connected'
      : 'Prediction service not reachable – start the FastAPI server';
  }

  /* ---------- 8. Results ---------- */

  function showResult(score) {
    assessCard.hidden = true;
    resultCard.hidden = false;

    const { SCORE_MIN, SCORE_MAX } = CONFIG;
    const fraction = Math.min(1, Math.max(0, (score - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)));

    // Describe where the score sits on the scale (position only – no clinical labels)
    const band = $('#scoreBand');
    const text = $('#resultText');
    band.classList.remove('low', 'high');
    if (fraction < 0.4) {
      band.textContent = 'Lower part of the scale';
      band.classList.add('low');
      text.textContent = 'Based on the habits you shared, the model places you toward the lower end of its scale. Many everyday factors can influence this, and the score is only a rough estimate.';
    } else if (fraction < 0.7) {
      band.textContent = 'Middle of the scale';
      text.textContent = 'Based on the habits you shared, the model places you around the middle of its scale. Small, steady changes to routine often matter more than any single number.';
    } else {
      band.textContent = 'Higher part of the scale';
      band.classList.add('high');
      text.textContent = 'Based on the habits you shared, the model places you toward the higher end of its scale, which is generally associated with better self-reported wellbeing.';
    }

    animateGauge(score, fraction);
    const heading = $('#result-title');
    heading.focus({ preventScroll: true });
    resultCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Animate the semicircle gauge and count the score up from 0. */
  function animateGauge(score, fraction) {
    const gauge = $('.gauge');
    const fill = $('#gaugeFill');
    const marker = $('#gaugeMarker');
    const valueEl = $('#scoreValue');
    const length = fill.getTotalLength();

    gauge.classList.remove('ready');
    fill.style.transition = 'none';
    fill.style.strokeDasharray = String(length);
    fill.style.strokeDashoffset = String(length);
    const point = fill.getPointAtLength(length * fraction);
    marker.setAttribute('cx', point.x.toFixed(2));
    marker.setAttribute('cy', point.y.toFixed(2));
    valueEl.textContent = score.toFixed(2);       // final value is always in the DOM (also for screen readers)
    resultCard.setAttribute('aria-label', `Estimated wellbeing score ${score.toFixed(2)} out of ${CONFIG.SCORE_MAX}`);

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      fill.style.transition = reduceMotion ? 'none' : '';
      fill.style.strokeDashoffset = String(length * (1 - fraction));
      gauge.classList.add('ready');
    }));

    if (reduceMotion) return;
    const duration = 1200;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      valueEl.textContent = (score * eased).toFixed(2);
      if (t < 1) requestAnimationFrame(tick); else valueEl.textContent = score.toFixed(2);
    };
    requestAnimationFrame(tick);
  }

  function retakeAssessment() {
    resetAssessment({ announce: false });
    assessCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast('Ready for a new assessment.', 'info');
  }

  function editAnswers() {
    resultCard.hidden = true;
    assessCard.hidden = false;
    goToStep(LAST_STEP - 1);
  }

  /* ---------- 9. Init ---------- */

  function init() {
    $('#year').textContent = new Date().getFullYear();
    initNavigation();
    initLiveValidation();

    nextBtn.addEventListener('click', handleNext);
    prevBtn.addEventListener('click', handlePrev);
    resetBtn.addEventListener('click', () => resetAssessment());
    form.addEventListener('submit', handleSubmit);
    $('#retakeBtn').addEventListener('click', retakeAssessment);
    $('#editBtn').addEventListener('click', editAnswers);

    // Enter on a single-line input moves to the next step instead of submitting early
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'number' && state.currentStep < LAST_STEP) {
        e.preventDefault();
        handleNext();
      }
    });

    goToStep(1, { scroll: false, focus: false });
    checkApiStatus();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
