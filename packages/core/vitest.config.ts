import { defineConfig } from 'vitest/config';

// Core tests are integration tests: they boot a core, run the simulator on real
// timers and spawn git. Shared CI runners are slower than a dev machine.
export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
