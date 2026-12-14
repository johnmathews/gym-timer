<script lang="ts">
 import { get } from "svelte/store";
 import { contentRotation, pointerInContent, screenSize, toContentRect } from "$lib/orientation";

 interface Props {
  label: string;
  color: string;
  value: number;
  values: number[];
  formatValue: (v: number) => string;
  formatRulerLabel: (v: number) => string;
  rulerLabelInterval: number;
  onchange: (value: number) => void;
  onclose: () => void;
  oncancel: () => void;
 }

 let {
  label,
  color,
  value,
  values,
  formatValue,
  formatRulerLabel,
  rulerLabelInterval,
  onchange,
  onclose,
  oncancel,
 }: Props = $props();

 let rulerEl: HTMLDivElement | undefined = $state(undefined);

 const maxIndex = $derived(values.length - 1);
 const valueIndex = $derived(Math.max(0, values.indexOf(value)));
 const fillPercent = $derived(maxIndex <= 0 ? 0 : (valueIndex / maxIndex) * 100);

 function tickPercent(index: number): number {
  return maxIndex <= 0 ? 0 : (index / maxIndex) * 100;
 }

 function isLabelTick(tickValue: number): boolean {
  return tickValue > 0 && tickValue % rulerLabelInterval === 0;
 }

 // Measured in the content's frame, so the drag follows a rotated layout ($lib/orientation)
 function valueFromPointer(e: PointerEvent): number {
  if (!rulerEl) return value;
  const rect = toContentRect(rulerEl.getBoundingClientRect(), get(contentRotation), screenSize());
  const y = pointerInContent(e).y - rect.top;
  const percent = Math.max(0, Math.min(y / rect.height, 1));
  const index = Math.round(percent * maxIndex);
  return values[index];
 }

 function handlePointerDown(e: PointerEvent) {
  const target = e.currentTarget as HTMLElement;
  target.setPointerCapture(e.pointerId);
  const newVal = valueFromPointer(e);
  onchange(newVal);
 }

 function handlePointerMove(e: PointerEvent) {
  const target = e.currentTarget as HTMLElement;
  if (!target.hasPointerCapture(e.pointerId)) return;
  const newVal = valueFromPointer(e);
  onchange(newVal);
 }

 function handlePointerUp(e: PointerEvent) {
  const target = e.currentTarget as HTMLElement;
  if (target.hasPointerCapture(e.pointerId)) {
   target.releasePointerCapture(e.pointerId);
   onclose();
  }
 }
</script>

<div class="ruler-picker" data-testid="ruler-picker">
 <!-- Fixed header — always visible, tap to close/confirm -->
 <button class="header" style:background-color={color} onclick={onclose}>
  <span class="header-label">{label}</span>
  <span class="header-value">{formatValue(value)}</span>
 </button>

 <!-- Ruler area — ticks at fixed positions, fill overlay slides down -->
 <!-- svelte-ignore a11y_no_static_element_interactions -->
 <div
  class="ruler"
  bind:this={rulerEl}
  onpointerdown={handlePointerDown}
  onpointermove={handlePointerMove}
  onpointerup={handlePointerUp}
 >
  <!-- Colored fill (slides down from top of ruler) -->
  <div class="fill" style:height="{fillPercent}%" style:background-color={color}></div>

  <!-- Handle at fill boundary -->
  <div class="handle-row" style:top="{fillPercent}%">
   <div class="handle-pill"></div>
  </div>

  <!-- Tick marks (uniformly spaced, always visible below fill) -->
  {#each values as tickVal, i (tickVal)}
   {@const pct = tickPercent(i)}
   {@const isLabel = isLabelTick(tickVal)}
   <div class="tick" class:tick-label={isLabel} style:top="{pct}%" data-testid="ruler-tick-{tickVal}">
    {#if isLabel}
     <span class="tick-text">{formatRulerLabel(tickVal)}</span>
    {/if}
    <div class="tick-line"></div>
   </div>
  {/each}
 </div>

 <!-- Bottom bar -->
 <div class="bottom-bar">
  <button class="cancel-btn" onclick={oncancel}>Cancel</button>
 </div>
</div>

<style>
 .ruler-picker {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  background: #000;
 }

 /* Fixed header — always big enough for text */
 .header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 60px max(24px, var(--safe-right)) 24px max(24px, var(--safe-left));
  border: none;
  cursor: pointer;
  flex-shrink: 0;
  touch-action: manipulation;
 }

 .header-label {
  font-size: 2.2rem;
  font-weight: 400;
  letter-spacing: 1px;
  color: #000;
 }

 .header-value {
  font-size: 2.5rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
  letter-spacing: 1px;
  color: #000;
 }

 /* Ruler area — fills remaining space */
 .ruler {
  flex: 1;
  position: relative;
  overflow: hidden;
  cursor: pointer;
  touch-action: none;
 }

 /* Colored fill — absolute, slides down from top, covers ticks */
 .fill {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 2;
 }

 /* Handle — sits at boundary */
 .handle-row {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  transform: translateY(-50%);
  z-index: 3;
  pointer-events: none;
 }

 .handle-pill {
  width: 40px;
  height: 5px;
  border-radius: 3px;
  background: #555;
 }

 /* Ticks — fixed positions, behind fill */
 .tick {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  height: 20px;
  transform: translateY(-50%);
  z-index: 1;
 }

 .tick-text {
  font-size: 0.85rem;
  color: #666;
  width: calc(34px + max(16px, var(--safe-left)));
  padding-left: max(16px, var(--safe-left));
  flex-shrink: 0;
 }

 .tick-line {
  flex: 1;
  height: 1px;
  background: #333;
  margin-right: max(16px, var(--safe-right));
 }

 .tick-label .tick-line {
  background: #555;
 }

 .bottom-bar {
  display: flex;
  align-items: center;
  padding: 12px max(16px, var(--safe-right)) max(12px, var(--safe-bottom)) max(16px, var(--safe-left));
  flex-shrink: 0;
 }

 .cancel-btn {
  background: #222;
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 10px 20px;
  font-size: 1rem;
  font-weight: 500;
  cursor: pointer;
  touch-action: manipulation;
 }

 .cancel-btn:active {
  opacity: 0.7;
 }
</style>
