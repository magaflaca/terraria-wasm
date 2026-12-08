import { t, lang } from './i18n.js';

const $ = (id) => document.getElementById(id);

export function initFeedback(relayHttp) {
  const dialog = $('feedback');
  const form = $('feedback-form');
  const message = $('feedback-message');
  const count = $('feedback-count');
  const status = $('feedback-status');
  const send = $('feedback-send');
  let closeTimer = 0;

  const say = (text, kind = '') => {
    status.textContent = text;
    status.className = 'feedback-status ' + kind;
  };
  const updateCount = () => { count.textContent = `${message.value.length} / ${message.maxLength}`; };
  const close = () => {
    clearTimeout(closeTimer);
    dialog.hidden = true;
  };

  $('open-feedback').addEventListener('click', () => {
    say('');
    send.disabled = false;
    send.textContent = t.send;
    updateCount();
    dialog.hidden = false;
    message.focus();
  });
  $('feedback-cancel').addEventListener('click', close);
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
  message.addEventListener('input', updateCount);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (data.message.trim().length < 10) return say(t.feedbackShort, 'error');
    send.disabled = true;
    send.textContent = t.sending;
    say('');
    let result = 'feedbackFailed';
    try {
      const res = await fetch(relayHttp + '/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          version: document.querySelector('.sub').textContent,
          lang,
          screen: `${screen.width}x${screen.height}`,
        }),
      });
      result = res.ok ? 'feedbackSent' : res.status === 429 ? 'feedbackLimited' : res.status === 400 ? 'feedbackShort' : 'feedbackFailed';
    } catch {}
    send.textContent = t.send;
    if (result === 'feedbackSent') {
      form.reset();
      updateCount();
      say(t.feedbackSent, 'ok');
      closeTimer = setTimeout(close, 2500);
    } else {
      send.disabled = false;
      say(t[result], 'error');
    }
  });
}
