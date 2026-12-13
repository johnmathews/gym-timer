<script lang="ts">
  import { formatTime } from "$lib/timer";

  interface Props {
    remaining: number;
  }

  let { remaining }: Props = $props();
</script>

<div class="countdown-display" aria-live="polite" aria-label="Time remaining">
  <span class="time" data-testid="countdown-time">{formatTime(remaining)}</span>
</div>

<style>
  .countdown-display {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: min(2rem, 3cqh);
  }

  .time {
    font-family: "Bebas Neue", sans-serif;
    font-size: min(30cqw, 35cqh);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
    color: rgba(0, 0, 0, 0.85);
  }

  @container app (min-width: 768px) {
    .time {
      font-size: min(20cqw, 40cqh);
    }
  }

  /* A phone in landscape is short: keep the digits small enough that the pause and
     finished buttons below them stay on screen */
  @container app (max-height: 500px) {
    .time {
      font-size: min(20cqw, 30cqh);
      line-height: 1;
    }
  }
</style>
