import { useEffect } from 'react'
import { useStore } from '../store'
import { careById, askLine, thanksLine } from '../lib/care'
import { SAFETY_CHECKS, mayShowIsland, nextCheck, simulatedSensor } from '../lib/safetyGate'
import GuidanceLine from './GuidanceLine'
import { RESPONSE_LEFT, RESPONSE_MAX_WIDTH } from './layout'

/**
 * The body-care request, from the creature's wish to the user's answer.
 *
 * Everything here is an OFFER. There is no timer on screen, nothing red, no sound, and every
 * path out ("later", "not today", "not right now") costs nothing and changes nothing about how
 * the creature behaves next (CLAUDE.md red lines 1, 3, 4).
 *
 * Two flows, and the split is a safety rule (lib/care.ts, lib/safetyGate.ts):
 *
 *  in-place    water, eyes, shoulders, a breath, a snack. The real desk stays in view the whole
 *              time; the island never appears. One tap to say yes.
 *
 *  open space  stretching, walking. The creature asks; if the user says yes, a room scan runs
 *              — SIMULATED here, and labelled so; on a headset it is the device's own scan —
 *              and only when all three checks pass does the island fade in, over the user's
 *              whole field of view, which is exactly the moment someone walks into a table.
 */

/** How long each simulated check takes to "look", in real seconds. Long enough to read as a scan. */
const SCAN_STEP_MS = 1100

export default function CareRequest() {
  const stage = useStore((s) => s.stage)
  const request = useStore((s) => s.careRequest)
  const care = useStore((s) => s.care)
  const gate = useStore((s) => s.gate)
  const clutter = useStore((s) => s.simulateClutter)
  const say = useStore((s) => s.say)
  const setExpression = useStore((s) => s.setExpression)
  const setStage = useStore((s) => s.setStage)
  const careDone = useStore((s) => s.careDone)
  const careLater = useStore((s) => s.careLater)
  const careDismiss = useStore((s) => s.careDismiss)
  const gateAccept = useStore((s) => s.gateAccept)
  const gatePass = useStore((s) => s.gatePass)
  const gateBlock = useStore((s) => s.gateBlock)
  const gateRescan = useStore((s) => s.gateRescan)
  const gateDecline = useStore((s) => s.gateDecline)
  const setViewYaw = useStore((s) => s.setViewYaw)
  const sessionSeconds = useStore((s) => s.sessionSeconds)

  const need = request ? careById(request) : null

  // The creature says its wish when the request opens.
  useEffect(() => {
    if (!request || !need) return
    setExpression(need.expression)
    // askCare has already counted this ask; the wording is the one for the previous count
    say(askLine({ ...care, asked: { ...care.asked, [request]: Math.max(0, (care.asked[request] ?? 1) - 1) } }, request))
  }, [request])

  // The simulated room scan: one check at a time, each taking a moment, so it reads as the
  // device looking at the room rather than as three buttons. Stops the moment anything blocks.
  useEffect(() => {
    if (gate.phase !== 'scanning') return
    const next = nextCheck(gate)
    if (!next) return
    const id = window.setTimeout(() => {
      if (simulatedSensor(next.id, gate.attempt, clutter)) gatePass(next.id)
      else {
        gateBlock(next.id)
        say(next.blocked + ' Could you clear a little room, then we can look again?')
        setExpression('curious')
      }
    }, SCAN_STEP_MS)
    return () => window.clearTimeout(id)
  }, [gate.phase, gate.confirmed.length, gate.attempt, clutter])

  // When every check has passed, the creature says so — and waits. The island does not start
  // on its own: the user chooses the moment ("Take me there").
  useEffect(() => {
    if (gate.phase === 'ready') {
      say('It looks clear. Whenever you are ready.')
      setExpression('happy')
    }
  }, [gate.phase])

  // The request UI belongs to the desk. On an outing the only controls are OutingControls', and the
  // gate is still 'ready' then — which would otherwise draw the scan panel over the wilderness.
  if (stage !== 'working' && stage !== 'overtime') return null
  if (!request || !need) return null

  const inPlace = need.setting === 'inPlace'
  const scanning = gate.phase === 'scanning' || gate.phase === 'blocked' || gate.phase === 'ready'

  const yes = () => {
    if (inPlace) {
      // do it at the desk; the island stays away
      setExpression('happy')
      say(thanksLine(care, request))
      careDone(sessionSeconds)
      window.setTimeout(() => say(null), 2600)
    } else {
      gateAccept()
      say('Before we go, let me look at the space around you.')
      setExpression('curious')
    }
  }
  const later = () => {
    careLater(sessionSeconds)
    say(null)
    setExpression('neutral')
  }
  const notToday = () => {
    careDismiss()
    say('Okay. I won’t ask about that again today.')
    setExpression('neutral')
    window.setTimeout(() => say(null), 2200)
  }
  const notNow = () => {
    gateDecline()
    careLater(sessionSeconds)
    say('That’s alright. Maybe in a bit.')
    setExpression('neutral')
    window.setTimeout(() => say(null), 2000)
  }

  return (
    <>
      {/* a small guidance mark on the real desk when there is something there to point at */}
      {inPlace && need.hint && <GuidanceLine x={window.innerWidth * 0.62} y={window.innerHeight * 0.74} label={need.hint} active side="left" />}

      {/* the answer row: one floating bar, the primary action bright, the way out quiet */}
      {!scanning && (
        <Row>
          <Btn primary onClick={yes}>
            {inPlace ? 'Sure' : 'Okay'}
          </Btn>
          <Btn onClick={later}>Later</Btn>
          <Btn quiet onClick={notToday}>
            Not today
          </Btn>
        </Row>
      )}

      {/* the simulated room scan */}
      {scanning && (
        <div
          className="clickable panel-glass"
          style={{ position: 'absolute', left: RESPONSE_LEFT, bottom: 70, width: `min(430px, ${RESPONSE_MAX_WIDTH})`, padding: '18px 20px 16px' }}
        >
          <div className="caption" style={{ marginBottom: 14 }}>Looking at the space · simulated scan</div>
          {SAFETY_CHECKS.map((c) => {
            const passed = gate.confirmed.includes(c.id)
            const failed = gate.phase === 'blocked' && gate.blockedBy === c.id
            const looking = gate.phase === 'scanning' && nextCheck(gate)?.id === c.id
            return (
              <div
                key={c.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  background: passed ? 'rgba(143,208,160,0.13)' : failed ? 'rgba(240,190,120,0.13)' : 'rgba(255,255,255,0.04)',
                  border: '1px solid ' + (passed ? 'rgba(143,208,160,0.34)' : failed ? 'rgba(240,190,120,0.40)' : 'rgba(255,255,255,0.09)'),
                  borderRadius: 16,
                  padding: '11px 13px',
                  marginBottom: 8,
                  fontSize: 13
                }}
              >
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    flex: 'none',
                    border: '1.5px solid ' + (passed ? '#8fd0a0' : failed ? '#f0be78' : 'rgba(255,255,255,0.4)'),
                    background: passed ? '#8fd0a0' : failed ? '#f0be78' : 'transparent',
                    boxShadow: passed || failed ? '0 0 14px 1px rgba(255,255,255,0.18)' : 'none',
                    animation: looking ? 'pulse 1s ease-in-out infinite' : undefined
                  }}
                />
                <span style={{ flex: 1 }} className="fade-text">{c.label}</span>
                <span className="tiny">{passed ? 'clear' : failed ? 'not yet' : looking ? 'looking…' : ''}</span>
              </div>
            )
          })}
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {mayShowIsland(gate) && (
              <Btn
                primary
                onClick={() => {
                  say('Here we go.')
                  setExpression('happy')
                  setViewYaw(0)
                  setStage('outing')
                }}
              >
                Take me there
              </Btn>
            )}
            {gate.phase === 'blocked' && <Btn onClick={gateRescan}>Look again</Btn>}
            <Btn quiet onClick={notNow}>
              Not right now
            </Btn>
          </div>
        </div>
      )}
    </>
  )
}

function Row({ children }: { children: React.ReactNode }) {
  return (
    <div className="pill-group" style={{ position: 'absolute', left: RESPONSE_LEFT, bottom: 84 }}>
      {children}
    </div>
  )
}

function Btn({ children, onClick, dim, disabled, primary, quiet }: { children: React.ReactNode; onClick: () => void; dim?: boolean; disabled?: boolean; primary?: boolean; quiet?: boolean }) {
  return (
    <button
      className={'clickable pill' + (primary ? ' is-primary' : quiet || dim ? ' is-quiet' : '')}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
