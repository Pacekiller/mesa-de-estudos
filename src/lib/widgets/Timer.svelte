<script lang="ts">
  import { onMount } from 'svelte';

  type T = {
    mode: 'foco' | 'crono' | 'alarme';
    focusMin: number; breakMin: number; phase: 'foco' | 'pausa';
    running: boolean; endAt: number; remain: number | null;
    cycles: number; day: string;
    swOn: boolean; swStart: number; swAcc: number;
    alarmTime: string; alarmOn: boolean; alarmAt: number;
  };
  let { data }: { data: T } = $props();

  let now = $state(Date.now());
  let alertMsg = $state('');
  let audio: AudioContext | null = null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const mmss = (ms: number) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
  };
  const dur = $derived(Math.max(1, +(data.phase === 'foco' ? data.focusMin : data.breakMin) || 1) * 60000);
  const left = $derived(Math.max(0, data.running ? data.endAt - now : (data.remain ?? dur)));
  const swSec = $derived(Math.floor((data.swAcc + (data.swOn ? now - data.swStart : 0)) / 1000));

  // O som só pode começar a partir de um clique; por isso é preparado nos botões.
  function arm() {
    try {
      audio ??= new AudioContext();
      if (audio.state === 'suspended') void audio.resume();
    } catch {}
  }
  function beep() {
    if (!audio) return;
    try {
      const t = audio.currentTime;
      [0, 0.35, 0.7, 1.5, 1.85, 2.2].forEach((o, i) => {
        const osc = audio!.createOscillator();
        const g = audio!.createGain();
        osc.frequency.value = i % 3 === 2 ? 1175 : 880;
        g.gain.setValueAtTime(0.0001, t + o);
        g.gain.exponentialRampToValueAtTime(0.25, t + o + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + o + 0.28);
        osc.connect(g);
        g.connect(audio!.destination);
        osc.start(t + o);
        osc.stop(t + o + 0.3);
      });
    } catch {}
  }
  function ring(msg: string) {
    alertMsg = msg;
    beep();
  }

  onMount(() => {
    const today = new Date().toDateString();
    if (data.day !== today) {
      data.day = today;
      data.cycles = 0;
    }
    const iv = setInterval(() => {
      now = Date.now();
      if (data.running && now >= data.endAt) {
        const was = data.phase;
        data.running = false;
        data.remain = null;
        if (was === 'foco') {
          data.cycles = (data.cycles | 0) + 1;
          data.phase = 'pausa';
        } else data.phase = 'foco';
        ring(was === 'foco' ? 'Foco concluído. Hora da pausa.' : 'Pausa encerrada. De volta ao foco.');
      }
      if (data.alarmOn && now >= data.alarmAt) {
        data.alarmOn = false;
        ring('Alarme das ' + data.alarmTime + '.');
      }
    }, 250);
    return () => clearInterval(iv);
  });

  function toggle() {
    arm();
    if (data.running) {
      data.remain = Math.max(0, data.endAt - Date.now());
      data.running = false;
    } else {
      data.endAt = Date.now() + left;
      data.running = true;
      data.remain = null;
      alertMsg = '';
    }
  }
  function reset(skip = false) {
    data.running = false;
    data.remain = null;
    if (skip) data.phase = data.phase === 'foco' ? 'pausa' : 'foco';
  }
  function stopwatch() {
    arm();
    if (data.swOn) {
      data.swAcc += Date.now() - data.swStart;
      data.swOn = false;
    } else {
      data.swStart = Date.now();
      data.swOn = true;
    }
  }
  function alarm() {
    arm();
    if (data.alarmOn) {
      data.alarmOn = false;
      return;
    }
    if (!/^\d\d:\d\d$/.test(data.alarmTime)) return;
    const [h, m] = data.alarmTime.split(':').map(Number);
    const t = new Date();
    t.setHours(h, m, 0, 0);
    if (t.getTime() <= Date.now()) t.setDate(t.getDate() + 1);
    data.alarmAt = t.getTime();
    data.alarmOn = true;
  }
  function minutes(key: 'focusMin' | 'breakMin', v: string) {
    data[key] = Math.min(240, Math.max(1, Math.round(+v) || 1));
    if (!data.running) data.remain = null;
  }
</script>

<div class="tm" class:ringing={!!alertMsg}>
  <div class="seg" role="tablist">
    {#each [['foco', 'Foco'], ['crono', 'Cronômetro'], ['alarme', 'Alarme']] as [m, label]}
      <button type="button" role="tab" aria-selected={data.mode === m} onclick={() => (data.mode = m as T['mode'])}>{label}</button>
    {/each}
  </div>
  {#if alertMsg}
    <div class="tm-alert" role="alert"><span>{alertMsg}</span><button class="btn" type="button" onclick={() => (alertMsg = '')}>Dispensar</button></div>
  {/if}

  {#if data.mode === 'foco'}
    <div class="tm-ring {data.phase}">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class="trk" cx="60" cy="60" r="54" />
        <circle class="prg" cx="60" cy="60" r="54" stroke-dasharray="339.3" stroke-dashoffset={(339.3 * (1 - left / dur)).toFixed(1)} transform="rotate(-90 60 60)" />
      </svg>
      <div class="tm-read"><span class="tm-phase">{data.phase === 'foco' ? 'Foco' : 'Pausa'}</span><span class="tm-time">{mmss(left)}</span></div>
    </div>
    <div class="row">
      <button class="btn pri" type="button" onclick={toggle}>{data.running ? 'Pausar' : data.remain != null ? 'Continuar' : 'Iniciar'}</button>
      <button class="btn" type="button" onclick={() => reset()}>Reiniciar</button>
      <button class="btn" type="button" onclick={() => reset(true)}>Pular</button>
    </div>
    <div class="tm-cfg">
      <label>Foco <input class="inp" type="number" min="1" max="240" value={data.focusMin} onchange={(e) => minutes('focusMin', e.currentTarget.value)} /> min</label>
      <label>Pausa <input class="inp" type="number" min="1" max="120" value={data.breakMin} onchange={(e) => minutes('breakMin', e.currentTarget.value)} /> min</label>
    </div>
    <p class="tm-note">Ciclos de foco concluídos hoje: {data.cycles | 0}</p>
  {:else if data.mode === 'crono'}
    <div class="tm-big">{pad(Math.floor(swSec / 3600))}:{pad(Math.floor((swSec % 3600) / 60))}:{pad(swSec % 60)}</div>
    <div class="row">
      <button class="btn pri" type="button" onclick={stopwatch}>{data.swOn ? 'Pausar' : data.swAcc ? 'Continuar' : 'Iniciar'}</button>
      <button class="btn" type="button" onclick={() => { data.swOn = false; data.swAcc = 0; }}>Zerar</button>
    </div>
    <p class="tm-note">Conta o tempo corrido de leitura, sem limite.</p>
  {:else}
    <div class="tm-big">{data.alarmOn ? mmss(data.alarmAt - now) : '--:--'}</div>
    <div class="row">
      <label style="font-size:12px;color:var(--muted)">Tocar às <input class="inp" type="time" value={data.alarmTime} onchange={(e) => { data.alarmTime = e.currentTarget.value; data.alarmOn = false; }} /></label>
    </div>
    <div class="row"><button class="btn pri" type="button" onclick={alarm}>{data.alarmOn ? 'Desarmar' : 'Armar alarme'}</button></div>
    <p class="tm-note">{data.alarmOn ? `Tempo restante até ${data.alarmTime}. O som toca se a mesa estiver aberta.` : 'Escolha um horário e arme o alarme.'}</p>
  {/if}
</div>
