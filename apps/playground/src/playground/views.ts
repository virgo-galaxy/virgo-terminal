import type { ExampleView } from './terminal/types';

export type PlaygroundView = ExampleView | 'connect-device' | 'workspace';

export const showLocalShellDemo = import.meta.env.DEV;
