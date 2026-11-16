<script lang="ts">
  import { onMount } from 'svelte';
  import type { WidgetRec } from '../core/types';
  import { getDef } from '../core/registry.svelte';
  import { LIMITS, Probe, frameDoc, makeFrame } from './sandbox';
  import { isCurrent, register, unregister, type Frame } from './watch';

  let { data, widget }: { data: Record<string, unknown>; widget: WidgetRec } = $props();

  const def = $derived(getDef(widget.type));
  const full = $derived(!!def && !def.maxOpen);

  let hold: HTMLDivElement;
  let msg = $state('');

  onMount(() => {
    const ext = def?.ext;
    if (!ext) return;
    const max = full ? LIMITS.dataFull : LIMITS.dataLimited;
    const f: Frame = {
      id: widget.id, extId: ext.id, fr: null, hello: 0, ready: false, beat: 0, born: 0, errored: false, blocked: false,
      say: (t) => (msg = t),
      restart: () => {
        hold.replaceChildren();
        Object.assign(f, { fr: null, hello: 0, ready: false });
        Probe.done(f.id);
        setTimeout(() => {
          if (isCurrent(f)) start();
        }, 1500);
      }
    };
    const start = () => {
      const fr = makeFrame(ext.name);
      fr.className = 'x-frame';
      Object.assign(f, { fr, hello: 0, ready: false, born: Date.now(), errored: false, blocked: false });
      Probe.add(f.id, { ext: ext.id });
      hold.replaceChildren(fr);
      fr.srcdoc = frameDoc(ext.code);
    };
    const on = (ev: MessageEvent) => {
      if (!f.fr || ev.source !== f.fr.contentWindow || ev.data?.mesa !== 1) return;
      const t = ev.data.t;
      if (t === 'hello') {
        f.hello = Date.now();
        f.fr.contentWindow!.postMessage({ mesa: 1, t: 'init', data: $state.snapshot(data), limited: !full }, '*');
      } else if (t === 'ready') {
        f.ready = true;
        f.beat = Date.now();
        Probe.done(f.id);
        Probe.live(true);
      } else if (t === 'beat') {
        f.beat = Date.now();
      } else if (t === 'save') {
        const d = ev.data.data;
        if (!d || typeof d !== 'object' || Array.isArray(d)) return;
        let s: string;
        try {
          s = JSON.stringify(d);
        } catch {
          return;
        }
        if (s.length > max) {
          msg = `A extensão tentou gravar mais que o limite de ${Math.round(max / 1000)} KB${full ? '' : ' do modo em avaliação'}. A última alteração não foi salva.`;
          return;
        }
        msg = '';
        for (const k of Object.keys(data)) delete data[k];
        Object.assign(data, JSON.parse(s));
      } else if (t === 'error') {
        msg = 'Erro na extensão: ' + String(ev.data.m).slice(0, 200);
        if (!f.ready) {
          f.errored = true;
          Probe.done(f.id);
        }
      }
    };
    window.addEventListener('message', on);
    register(f);
    start();
    return () => {
      window.removeEventListener('message', on);
      unregister(f);
    };
  });
</script>

{#if !full}<div class="x-note">Extensão em avaliação: uso limitado</div>{/if}
<div class="x-hold" bind:this={hold}></div>
{#if msg}<div class="x-msg" role="status">{msg}</div>{/if}
