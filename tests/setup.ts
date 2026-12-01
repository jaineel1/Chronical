import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

// A screen that reads many tables can take more than the default second to settle on a busy machine
// (the console reads every part's context before a line is sent). Waits still end the moment they pass.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
});
