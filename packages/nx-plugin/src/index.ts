import { type CreateNodesV2 } from '@nx/devkit';

export const createNodesV2: CreateNodesV2 = [
  '**/package.json',
  async (packageJsonPaths) => {
    return packageJsonPaths.map((p) => [p, { projects: {} }]);
  },
];
