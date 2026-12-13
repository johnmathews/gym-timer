<script lang="ts">
  import type { Orientation } from "$lib/orientation";

  interface Props {
    /** The orientation the app shows now; the button offers the other one */
    displayed: Orientation;
    onclick: () => void;
  }

  let { displayed, onclick }: Props = $props();

  const target: Orientation = $derived(displayed === "portrait" ? "landscape" : "portrait");
</script>

<button
  class="orientation-btn"
  data-testid="orientation-button"
  data-target={target}
  {onclick}
  aria-label={target === "landscape" ? "Switch to landscape" : "Switch to portrait"}
>
  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if target === "landscape"}
      <!-- A phone lying on its side, home indicator to the right -->
      <rect x="2" y="6" width="20" height="12" rx="2.5" />
      <line x1="18.5" y1="10" x2="18.5" y2="14" />
    {:else}
      <!-- A phone standing upright, home indicator at the bottom -->
      <rect x="6" y="2" width="12" height="20" rx="2.5" />
      <line x1="10" y1="18.5" x2="14" y2="18.5" />
    {/if}
  </svg>
</button>

<style>
  .orientation-btn {
    background: none;
    border: none;
    color: inherit;
    cursor: pointer;
    padding: 4px;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    line-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .orientation-btn:active {
    opacity: 0.7;
  }
</style>
