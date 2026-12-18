import { WebWorkerRpcClient } from '@lvce-editor/rpc'
import { commandMap } from './parts/Ts7Worker/Ts7Worker.ts'

export { commandMap } from './parts/Ts7Worker/Ts7Worker.ts'

if (!globalThis.rpc) {
  // eslint-disable-next-line unicorn/no-global-object-property-assignment, unicorn/no-top-level-side-effects -- worker entry point: importing it starts the RPC client
  globalThis.rpc = await WebWorkerRpcClient.create({
    commandMap,
  })
}
