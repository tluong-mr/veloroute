import { MAX_NAME_LENGTH, sanitizeName } from './riders.js';

/**
 * Ride Together modal, left-side room panel, rider list, and countdown overlay.
 * All user-provided strings (names, room codes, messages) are rendered strictly via textContent.
 */
export class RoomUi {
  constructor(els, { onCreate, onJoin, onStart, onLeave } = {}) {
    this.els = els;
    this.onCreate = onCreate || (() => {});
    this.onJoin = onJoin || (() => {});
    this.onStart = onStart || (() => {});
    this.onLeave = onLeave || (() => {});

    this._mode = 'create'; // 'create' | 'join'
    this._joinCode = '';
    this._activeCode = '';
    this._copyTimer = null;

    this._bindEvents();
  }

  _bindEvents() {
    const e = this.els;

    e.btnCloseModal.addEventListener('click', () => this.closeModal());
    e.modal.addEventListener('click', (ev) => {
      if (ev.target === e.modal) this.closeModal();
    });

    e.form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const name = sanitizeName(e.inputName.value);
      e.inputName.value = name;
      if (this._mode === 'join') {
        this.onJoin({ name, code: this._joinCode });
      } else {
        this.onCreate({
          name,
          keep: Boolean(e.checkKeep.checked),
          trim: Boolean(e.checkTrim.checked),
        });
      }
    });

    e.btnCopyLink.addEventListener('click', async () => {
      if (!this._activeCode) return;
      const base = `${window.location.origin}${window.location.pathname}${window.location.search}`;
      const link = `${base}#room=${this._activeCode}`;
      try {
        await navigator.clipboard.writeText(link);
        e.btnCopyLink.textContent = 'Copied!';
      } catch {
        window.prompt('Copy invite link:', link);
        e.btnCopyLink.textContent = 'Link Ready';
      }
      if (this._copyTimer) clearTimeout(this._copyTimer);
      this._copyTimer = setTimeout(() => {
        e.btnCopyLink.textContent = 'Copy Invite Link';
      }, 2000);
    });

    e.btnStart.addEventListener('click', () => this.onStart());
    e.btnLeave.addEventListener('click', () => this.onLeave());
  }

  openModal(code = null, defaultName = '') {
    const e = this.els;
    const cleanCode = code ? String(code).trim().toUpperCase() : '';
    this._mode = cleanCode ? 'join' : 'create';
    this._joinCode = cleanCode;

    e.inputName.maxLength = MAX_NAME_LENGTH;
    if (defaultName && !e.inputName.value) {
      e.inputName.value = sanitizeName(defaultName);
    }

    if (this._mode === 'join') {
      e.modalTitle.textContent = 'Join Ride';
      e.modalSubtitle.textContent = `Invite code: ${cleanCode}`;
      e.createOptions.classList.add('hidden');
      e.btnSubmit.textContent = 'Join Ride';
    } else {
      e.modalTitle.textContent = 'Ride Together';
      e.modalSubtitle.textContent = 'Create a live group ride using your current route (up to 8 riders).';
      e.createOptions.classList.remove('hidden');
      e.btnSubmit.textContent = 'Create Ride';
    }

    e.modalError.textContent = '';
    e.modalError.classList.add('hidden');
    e.modal.classList.remove('hidden');
    e.inputName.focus();
  }

  setModalError(text) {
    const e = this.els;
    e.modalError.textContent = text || '';
    e.modalError.classList.toggle('hidden', !text);
  }

  closeModal() {
    this.els.modal.classList.add('hidden');
  }

  showRoom({ code, keep }) {
    const e = this.els;
    this._activeCode = String(code || '').toUpperCase();
    e.codeBadge.textContent = this._activeCode;
    e.keepBadge.textContent = keep ? 'Keep Together' : 'Free Pace';
    e.keepBadge.classList.toggle('keep-on', Boolean(keep));
    e.panel.classList.remove('hidden');
    this.setMessage('');
    this.setCountdown(null);
  }

  setPhase(phase) {
    const e = this.els;
    if (phase === 'joining') {
      e.phaseBadge.textContent = 'Joining…';
      e.btnStart.classList.add('hidden');
    } else if (phase === 'lobby') {
      e.phaseBadge.textContent = 'Lobby';
      e.btnStart.classList.remove('hidden');
      e.btnStart.disabled = false;
    } else if (phase === 'countdown') {
      e.phaseBadge.textContent = 'Starting…';
      e.btnStart.classList.add('hidden');
    } else if (phase === 'riding') {
      e.phaseBadge.textContent = 'Riding';
      e.btnStart.classList.add('hidden');
    }
  }

  setCountdown(n) {
    const el = this.els.countdown;
    if (n === null || n === undefined) {
      el.classList.add('hidden');
      el.textContent = '';
    } else {
      el.textContent = String(n);
      el.classList.remove('hidden');
    }
  }

  setMessage(text) {
    const el = this.els.message;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
  }

  setRiders(rows) {
    const list = this.els.riderList;
    list.textContent = '';

    for (const row of rows) {
      const item = document.createElement('div');
      item.className = 'room-rider-row';
      if (row.isSelf) item.classList.add('is-self');
      if (row.stale) item.classList.add('is-stale');

      const left = document.createElement('div');
      left.className = 'room-rider-left';

      const dot = document.createElement('span');
      dot.className = 'room-rider-dot';
      dot.style.background = row.color;

      const nameEl = document.createElement('span');
      nameEl.className = 'room-rider-name';
      nameEl.textContent = row.name;

      left.appendChild(dot);
      left.appendChild(nameEl);

      const right = document.createElement('div');
      right.className = 'room-rider-right';

      if (row.stale) {
        const st = document.createElement('span');
        st.className = 'room-rider-stale';
        st.textContent = 'reconnecting';
        right.appendChild(st);
      } else {
        const wEl = document.createElement('span');
        wEl.className = 'room-rider-watts';
        wEl.textContent = `${Math.round(row.watts || 0)}W`;

        const gapEl = document.createElement('span');
        gapEl.className = 'room-rider-gap';
        gapEl.textContent = row.gapText || '';

        right.appendChild(wEl);
        if (row.gapText) right.appendChild(gapEl);
      }

      item.appendChild(left);
      item.appendChild(right);
      list.appendChild(item);
    }
  }

  hideRoom() {
    this._activeCode = '';
    this.els.panel.classList.add('hidden');
    this.setCountdown(null);
    this.setMessage('');
    this.els.riderList.textContent = '';
  }
}
