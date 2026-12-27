// The buttons under a cloud session's question: a click sends that answer.

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { openCloudAnswers } from '../../../../../../shared/native-chat/transcript/messages/cloud-answers'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStructuredAgentSessionCloudStatus } from '../../session/status/structured-agent-session-status-hooks'

const CloudAnswersContext = createContext<ReturnType<typeof openCloudAnswers>>(null)
const CloudAnswerSendContext = createContext<(answer: string) => void>(() => {})

export function NativeChatCloudAnswersProvider({
  sessionId,
  target,
  messages,
  send,
  children
}: {
  sessionId: string
  target: RuntimeClientTarget
  messages: readonly NativeChatMessage[]
  send: (answer: string) => void
  children: ReactNode
}): React.JSX.Element {
  const readState = useStructuredAgentSessionCloudStatus(sessionId, target)?.readState
  const open = useMemo(() => openCloudAnswers(messages, readState), [messages, readState])
  return (
    <CloudAnswerSendContext.Provider value={send}>
      <CloudAnswersContext.Provider value={open}>{children}</CloudAnswersContext.Provider>
    </CloudAnswerSendContext.Provider>
  )
}

export function NativeChatCloudAnswerButtons({
  messageId
}: {
  messageId: string
}): React.JSX.Element | null {
  const open = useContext(CloudAnswersContext)
  const send = useContext(CloudAnswerSendContext)
  if (open?.messageId !== messageId) {
    return null
  }
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {open.answers.map((answer) => (
        <Button
          key={answer}
          variant="outline"
          size="sm"
          className="h-auto min-h-7 max-w-full py-1 text-left whitespace-normal"
          onClick={() => send(answer)}
        >
          {answer}
        </Button>
      ))}
    </div>
  )
}
