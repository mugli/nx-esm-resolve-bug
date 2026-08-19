import { type Tree } from '@nx/devkit';
import { greet } from '@example/utils';

export default function syncGenerator(tree: Tree) {
  tree.write('sync-output.txt', greet('sync'));
}
