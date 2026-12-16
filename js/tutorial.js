/**
 * tutorial.js – Vollständiges, mehrseitiges Tutorial:
 * Ziel des Spiels, Tasten, Christmas Tree, Launch, Schalten, Timeslip,
 * Credits & Tuning, Spielmodi und Tipps. Mit kleinen animierten Grafiken.
 */

const kbd = (k) => `<kbd>${k}</kbd>`;

/** Tastennamen je nach Gerät (Tastatur oder Touch) */
function keys(touch) {
  return touch
    ? { gas: '<b class="k-gas">GAS</b> (links) halten', go: '<b class="k-go">LAUNCH/SCHALTEN</b> (rechts)', goShort: '<b class="k-go">SCHALTEN</b>' }
    : { gas: `${kbd('Shift')} halten`, go: `${kbd('Leertaste')} (oder ${kbd('↑')})`, goShort: kbd('Leertaste') };
}

/**
 * Seiteninhalte. visual: Name einer animierten Grafik (siehe VISUALS)
 */
export function tutorialPages(touch) {
  const k = keys(touch);
  return [
    {
      kicker: 'Willkommen',
      title: 'Ziel des Spiels',
      visual: 'goal',
      body: `
        <p>Shift Perfect ist ein <b>Drag Race über die Viertelmeile (402 m)</b>. Zwei Autos, zwei Bahnen, geradeaus. Wer zuerst im Ziel ist, gewinnt.</p>
        <p>Gas gibst du im Rennen <b>nicht</b> selbst, dein Auto fährt automatisch Vollgas. Gewonnen wird mit drei Dingen:</p>
        <ol class="tut-list">
          <li><b>Reaktion:</b> genau bei Grün starten, nicht früher.</li>
          <li><b>Launch:</b> mit der richtigen Drehzahl losfahren.</li>
          <li><b>Schalten:</b> jeden Gang im perfekten Moment hochschalten.</li>
        </ol>`,
    },
    {
      kicker: 'Steuerung',
      title: touch ? 'Deine zwei Buttons' : 'Deine Tasten',
      visual: touch ? 'touch' : 'keys',
      body: touch
        ? `
        <table class="tut-keys">
          <tr><td><b class="k-gas">GAS</b> links</td><td>Gedrückt halten = Motor hochdrehen (nur vor dem Start)</td></tr>
          <tr><td><b class="k-go">LAUNCH</b> rechts</td><td>Bei Grün antippen = Start</td></tr>
          <tr><td><b class="k-go">SCHALTEN</b> rechts</td><td>Im Rennen antippen = einen Gang hoch</td></tr>
          <tr><td>❚❚ oben links</td><td>Pause</td></tr>
        </table>
        <p class="muted">Halte das Gerät quer. Mit Tastatur gilt: ${kbd('Shift')} = Gas, ${kbd('Leertaste')} = Launch/Schalten.</p>`
        : `
        <table class="tut-keys">
          <tr><td>${kbd('Shift')} halten</td><td>Gas: Motor vor dem Start hochdrehen (links oder rechts)</td></tr>
          <tr><td>${kbd('Leertaste')}</td><td>Bei Grün: <b>Launch</b> · im Rennen: <b>hochschalten</b></td></tr>
          <tr><td>${kbd('↑')}</td><td>Alternative zur Leertaste</td></tr>
          <tr><td>${kbd('Esc')} / ${kbd('P')}</td><td>Pause</td></tr>
          <tr><td>${kbd('Enter')} / ${kbd('R')} / ${kbd('Leertaste')}</td><td>Nochmal (auf dem Ergebnis-Screen)</td></tr>
          <tr><td>${kbd('M')}</td><td>Ton an/aus</td></tr>
          <tr><td>${kbd('H')}</td><td>Dieses Tutorial (im Menü)</td></tr>
        </table>`,
    },
    {
      kicker: 'Schritt 1 · Reaktion',
      title: 'Der Christmas Tree',
      visual: 'tree',
      body: `
        <p>Die Startampel zwischen den Bahnen zählt herunter. Deine Bahn ist die <b>rechte Spalte</b>.</p>
        <ol class="tut-list">
          <li><b>Pre-Stage &amp; Stage</b> (kleine weiße Lichter): Die Autos stehen an der Linie.</li>
          <li><b>3× Gelb</b> nacheinander, je 0,5 Sekunden.</li>
          <li><b>Grün</b>: Jetzt ${k.go} drücken!</li>
        </ol>
        <p>Deine <b>Reaktionszeit (RT)</b> wird in Sekunden gemessen. Unter 0,100 s gibt es den <b>Hole-Shot-Bonus</b>.</p>
        <p class="warn">Startest du vor Grün, leuchtet <b>Rot</b>: Frühstart, das Rennen ist sofort verloren.</p>`,
    },
    {
      kicker: 'Schritt 2 · Launch',
      title: 'Die richtige Startdrehzahl',
      visual: 'gauge',
      body: `
        <p>Vor dem Start ${k.gas}: Die Drehzahl steigt. Lässt du los, fällt sie wieder.</p>
        <p>Halte die Nadel im <b class="g">grünen Fenster</b> am Drehzahlmesser. Die LED-Leiste leuchtet dann komplett grün. Tipp: kurz antippen statt dauerhaft halten.</p>
        <ul class="tut-list">
          <li><b class="g">Im Fenster</b>: sauberer Start, in der Mitte „Perfect“ mit mehr Grip und +40 Credits.</li>
          <li><b class="r">Zu hoch</b>: Die Reifen drehen durch (Wheelspin, Rauch), das kostet bis über 1 Sekunde.</li>
          <li><b class="y">Zu niedrig</b>: Der Motor fällt ins Drehzahlloch und das Auto kommt schwach weg.</li>
        </ul>
        <p class="muted">Jedes Auto hat ein eigenes Fenster. Der Brute V8 ist besonders knifflig, bessere Reifen machen das Fenster breiter.</p>`,
    },
    {
      kicker: 'Schritt 3 · Schalten',
      title: 'Shift-Lights lesen',
      visual: 'leds',
      body: `
        <p>Über dem Drehzahlmesser füllt sich die LED-Leiste: <b class="g">grün</b> → <b class="y">gelb</b> → <b class="r">rot</b>. Blinken <b class="b">alle LEDs blau</b>, ist der perfekte Schaltpunkt erreicht. Jetzt ${k.goShort}!</p>
        <ul class="tut-list">
          <li><b class="b">Perfect</b>: genau im blauen Bereich (+25 Credits).</li>
          <li><b class="g">Good</b>: knapp daneben (+10 Credits).</li>
          <li><b class="y">Early</b>: zu früh, du verschenkst Leistung.</li>
          <li><b class="r">Late</b>: zu spät. Im Begrenzer stottert der Motor und du verlierst Zeit (kein Motorschaden).</li>
        </ul>
        <p class="muted">Der blaue Strich am Drehzahlmesser zeigt den optimalen Schaltpunkt. Beim Vanta GT ist das Perfect-Fenster besonders schmal.</p>`,
    },
    {
      kicker: 'Auswertung',
      title: 'Sieg & Timeslip',
      visual: 'slip',
      body: `
        <p>Es gewinnt, wer die kleinere Summe aus <b>Reaktionszeit + Laufzeit</b> hat, genau wie im echten Drag Racing. Eine schnelle Reaktion kann also ein langsameres Auto retten.</p>
        <p>Nach jedem Lauf bekommst du einen <b>Timeslip</b>:</p>
        <ul class="tut-list">
          <li><b>R/T</b>: Reaktionszeit an der Ampel.</li>
          <li><b>60 ft</b>: zeigt, wie gut dein Launch war (je kleiner, desto besser).</li>
          <li><b>330 ft, 1/8 Meile, 1000 ft</b>: Zwischenzeiten.</li>
          <li><b>1/4 Meile</b>: deine Laufzeit (ET) und dein Endtempo in km/h.</li>
        </ul>
        <p class="muted">Ist es im Ziel ganz knapp, läuft eine kurze Zeitlupe. „Nochmal“ startet sofort ein neues Rennen.</p>`,
    },
    {
      kicker: 'Fortschritt',
      title: 'Credits, Garage & Tuning',
      visual: 'credits',
      body: `
        <p><b>Credits</b> gibt es für Siege, Perfect Launches, gute Schaltvorgänge, Hole Shots und neue Rekorde.</p>
        <ul class="tut-list">
          <li><b>Garage</b>: neue Autos kaufen (Vanta GT 4.500 Cr, Brute V8 8.000 Cr) und Lackfarbe wählen. Den Volt-E gibt es nur über die Bonus-Challenge.</li>
          <li><b>Tuning</b>: Motor, Turbo, Getriebe, Reifen, Gewicht, je 3 Stufen. Das Leistungsdiagramm zeigt vorher und nachher.</li>
          <li><b>Achsübersetzung</b> (gratis): Kurz bringt mehr Zugkraft, Lang mehr Endtempo.</li>
        </ul>
        <p class="muted">In der Tuning-Ansicht siehst du die „ideale“ Zeit deines Autos. Daran merkst du, ob ein Upgrade sich lohnt.</p>`,
    },
    {
      kicker: 'Spielmodi',
      title: 'Drei Arten zu fahren',
      visual: 'modes',
      body: `
        <ul class="tut-list tut-modes">
          <li><b>Karriere</b>: 10 KI-Gegner, jeder stärker als der letzte, am Ende der <b>Boss</b>. Danach wartet die Bonus-Challenge um den Volt-E. Besiegte Gegner kannst du für Revanchen erneut fordern.</li>
          <li><b>Time Attack</b>: Du fährst gegen deinen eigenen <b>Ghost</b>, also deinen besten Lauf mit diesem Auto. Jede neue Bestzeit ersetzt den Ghost.</li>
          <li><b>Daily Challenge</b>: Jeden Tag ein festes Auto mit festem Setup. Jage deine Tagesbestzeit und halte deine <b>🔥 Serie</b> am Leben, indem du jeden Tag fährst.</li>
        </ul>`,
    },
    {
      kicker: 'Los geht’s',
      title: 'Profi-Tipps',
      visual: 'go',
      body: `
        <ul class="tut-list">
          <li>Beim <b>dritten Gelb</b> bleiben noch 0,5 s bis Grün. Wer den Rhythmus spürt, reagiert schneller.</li>
          <li>Bring die Drehzahl <b>vor</b> dem ersten Gelb ins Fenster und halte sie dort mit kurzen Tipps.</li>
          <li>Lieber eine Spur <b>früh</b> als im Begrenzer schalten: „Late“ kostet mehr als „Early“.</li>
          <li>Verlierst du knapp, schau auf deine <b>60-ft-Zeit</b>: Meist liegt es am Launch.</li>
          <li>Stecken die ersten Credits in <b>Reifen</b>, wird der Start leichter.</li>
        </ul>
        <p>Das Tutorial findest du jederzeit wieder: Menü → <b>Tutorial</b>, das <b>?</b> oben rechts${touch ? '' : ` oder ${kbd('H')}`}.</p>`,
    },
  ];
}

/* ---------- Grafiken (HTML) ---------- */

const arcPath = (cx, cy, r, f0, f1) => {
  // Halbkreis von links (f=0) über oben nach rechts (f=1)
  const p = (f) => [cx - r * Math.cos(f * Math.PI), cy - r * Math.sin(f * Math.PI)];
  const [x0, y0] = p(f0);
  const [x1, y1] = p(f1);
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
};

const WIN_LO = 0.45;
const WIN_HI = 0.64;

export function visualHTML(name, touch) {
  switch (name) {
    case 'goal':
      return `<div class="tv-goal">
        <div class="tv-step"><span class="tv-num">1</span><b>Reaktion</b><small>Start bei Grün</small></div>
        <div class="tv-step"><span class="tv-num">2</span><b>Launch</b><small>Drehzahl im Fenster</small></div>
        <div class="tv-step"><span class="tv-num">3</span><b>Schalten</b><small>LEDs blau = jetzt</small></div>
        <div class="tv-strip"><i class="tv-car me"></i><i class="tv-car op"></i><span>402 m</span></div>
      </div>`;
    case 'keys':
      return `<div class="tv-keys">
        <div class="tv-key wide hold"><span>Shift</span><small>halten = Gas</small></div>
        <div class="tv-key space tap"><span>Leertaste</span><small>Launch &amp; Schalten</small></div>
      </div>`;
    case 'touch':
      return `<div class="tv-touch">
        <div class="tv-btn gas hold">GAS<small>halten</small></div>
        <div class="tv-phone"></div>
        <div class="tv-btn go tap">SCHALTEN</div>
      </div>`;
    case 'tree':
      return `<div class="tv-tree"><div class="tv-tree-col">
          <i class="b pre"></i><i class="b stage"></i><i class="b amber" data-i="0"></i><i class="b amber" data-i="1"></i><i class="b amber" data-i="2"></i><i class="b green"></i><i class="b red"></i>
        </div><div class="tv-tree-label" id="tv-tree-label">Pre-Stage</div></div>`;
    case 'gauge':
      return `<div class="tv-gauge">
        <svg viewBox="0 0 200 118" aria-hidden="true">
          <path d="${arcPath(100, 106, 82, 0, 1)}" stroke="rgba(255,255,255,.1)" stroke-width="12" fill="none" stroke-linecap="round"/>
          <path d="${arcPath(100, 106, 82, 0.88, 1)}" stroke="#ff3030" stroke-opacity=".6" stroke-width="12" fill="none"/>
          <path d="${arcPath(100, 106, 68, WIN_LO, WIN_HI)}" stroke="#2bff7a" stroke-width="6" fill="none" stroke-linecap="round"/>
          <line id="tv-needle" x1="100" y1="106" x2="30" y2="106" stroke="#ff7a00" stroke-width="4" stroke-linecap="round"/>
          <circle cx="100" cy="106" r="6" fill="#ff7a00"/>
        </svg>
        <div class="tv-leds small" id="tv-gauge-leds">${'<i></i>'.repeat(10)}</div>
        <div class="tv-caption" id="tv-gauge-label">…</div>
      </div>`;
    case 'leds':
      return `<div class="tv-ledwrap">
        <div class="tv-leds" id="tv-leds">${Array.from({ length: 10 }, (_, i) => `<i class="${i < 4 ? 'g' : i < 7 ? 'y' : 'r'}"></i>`).join('')}</div>
        <div class="tv-caption" id="tv-led-label">…</div>
      </div>`;
    case 'slip':
      return `<div class="tv-slip">
        <div class="tv-slip-head">TIMESLIP</div>
        <div><span>R/T</span><b>0,142</b></div>
        <div><span>60 ft</span><b>2,214</b></div>
        <div><span>1/8 Meile</span><b>7,385</b></div>
        <div class="et"><span>1/4 Meile</span><b>11,486</b></div>
        <div><span>km/h</span><b>201,7</b></div>
        <div class="sum"><span>RT + ET</span><b>11,628</b></div>
      </div>`;
    case 'credits':
      return `<div class="tv-credits">
        <div><span>Sieg</span><b>+300</b></div>
        <div><span>Perfect Launch</span><b>+40</b></div>
        <div><span>4× Perfect Shift</span><b>+100</b></div>
        <div><span>Hole Shot</span><b>+30</b></div>
        <div><span>Neuer Rekord</span><b>+150</b></div>
        <div class="total"><span>Gesamt</span><b>+620 Cr</b></div>
      </div>`;
    case 'modes':
      return `<div class="tv-modes">
        <div><b>🏁</b><span>Karriere</span></div>
        <div><b>👻</b><span>Time Attack</span></div>
        <div><b>🔥</b><span>Daily</span></div>
      </div>`;
    case 'go':
      return `<div class="tv-go"><div class="brand-mark big">SP</div><b>Viel Erfolg!</b></div>`;
    default:
      return '';
  }
}

/* ---------- Animationen (laufen nur auf der sichtbaren Seite) ---------- */

/** Wird jeden Frame mit der Zeit t (s) seit Seitenaufruf aufgerufen */
export function animateVisual(name, root, t) {
  if (name === 'tree') {
    // Zeitlauf: Pre-Stage 0,3 s · Stage 0,9 s · Gelb ab 1,6 s je 0,5 s · Grün 3,1 s · Pause bis 5,2 s
    const c = t % 5.2;
    const on = (sel, v) => root.querySelectorAll(sel).forEach((el) => el.classList.toggle('on', v));
    on('.pre', c > 0.3);
    on('.stage', c > 0.9);
    root.querySelectorAll('.amber').forEach((el) => {
      const i = +el.dataset.i;
      el.classList.toggle('on', c > 1.6 + i * 0.5 && c < 2.1 + i * 0.5);
    });
    on('.green', c > 3.1);
    const label = root.querySelector('#tv-tree-label');
    if (label) {
      let txt = 'Bereit…';
      if (c > 0.3) txt = 'Pre-Stage';
      if (c > 0.9) txt = 'Stage';
      if (c > 1.6) txt = 'Gelb 1';
      if (c > 2.1) txt = 'Gelb 2';
      if (c > 2.6) txt = 'Gelb 3 – gleich!';
      if (c > 3.1) txt = 'GRÜN – jetzt starten!';
      label.textContent = txt;
      label.className = 'tv-tree-label' + (c > 3.1 ? ' go' : '');
    }
  } else if (name === 'gauge') {
    // Nadel pendelt durch alle drei Zonen
    const f = 0.5 + 0.43 * Math.sin(t * 1.15);
    const needle = root.querySelector('#tv-needle');
    if (needle) {
      const a = f * Math.PI;
      needle.setAttribute('x2', (100 - 74 * Math.cos(a)).toFixed(1));
      needle.setAttribute('y2', (106 - 74 * Math.sin(a)).toFixed(1));
    }
    let state = 'low';
    if (f > WIN_HI) state = 'high';
    else if (f >= WIN_LO) state = 'ok';
    const label = root.querySelector('#tv-gauge-label');
    const leds = root.querySelector('#tv-gauge-leds');
    if (label && label.dataset.s !== state) {
      label.dataset.s = state;
      label.textContent = state === 'ok' ? 'Im grünen Fenster → sauberer Launch' : state === 'high' ? 'Zu hoch → Wheelspin' : 'Zu niedrig → Motor fällt ins Loch';
      label.className = 'tv-caption ' + (state === 'ok' ? 'g' : state === 'high' ? 'r' : 'y');
    }
    if (leds) {
      leds.className = 'tv-leds small ' + (state === 'ok' ? 'window' : state === 'high' ? 'over' : '');
      const n = state === 'low' ? Math.floor((f / WIN_LO) * 9) : 10;
      leds.querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i < n));
    }
  } else if (name === 'leds') {
    // Füllen in 2 s, dann 0,8 s blau blinken, dann „Schalten!“ und von vorn
    const c = t % 3.4;
    const leds = root.querySelector('#tv-leds');
    const label = root.querySelector('#tv-led-label');
    if (!leds) return;
    let state;
    let n = 0;
    if (c < 2) { state = 'fill'; n = Math.floor((c / 2) * 10) + 1; }
    else if (c < 2.9) state = 'perfect';
    else state = 'shifted';
    leds.className = 'tv-leds ' + (state === 'perfect' ? 'perfect' : '');
    leds.querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', state === 'fill' ? i < n : state === 'perfect'));
    const txt = state === 'fill' ? (n <= 4 ? 'Noch warten…' : n <= 7 ? 'Gleich…' : 'Bereit machen…') : state === 'perfect' ? 'BLAU → jetzt schalten!' : 'PERFECT!';
    if (label && label.textContent !== txt) {
      label.textContent = txt;
      label.className = 'tv-caption ' + (state === 'fill' ? '' : 'b');
    }
  }
}
