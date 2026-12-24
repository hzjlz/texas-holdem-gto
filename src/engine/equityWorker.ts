import { calculateEquity, EquityInput, EquityResult } from './equity'

interface EquityWorkerRequest {
  id: number
  payload: EquityInput
}

interface EquityWorkerResponse {
  id: number
  result: EquityResult
}

self.onmessage = (event: MessageEvent<EquityWorkerRequest>) => {
  const { id, payload } = event.data
  const result = calculateEquity(payload)
  const response: EquityWorkerResponse = { id, result }
  self.postMessage(response)
}
