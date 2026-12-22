import { WebWorkerRpcClient } from '@lvce-editor/rpc'
import { commandMap } from './parts/Ts7Worker/Ts7Worker.ts'

export { commandMap } from './parts/Ts7Worker/Ts7Worker.ts'

const main = async (): Promise<void> => {
  if (!globalThis.rpc) {
    // eslint-disable-next-line unicorn/no-global-object-property-assignment -- worker entry point: importing it starts the RPC client
    globalThis.rpc = await WebWorkerRpcClient.create({
      commandMap,
    })
  }
}

main()
