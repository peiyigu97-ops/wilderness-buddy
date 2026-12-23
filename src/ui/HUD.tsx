import React, { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import TerrainOutline from './TerrainOutline'
import GuidanceLine from './GuidanceLine'
import DemoPanel from './DemoPanel'
import CareRequest from './CareRequest'
import LookAround from './LookAround'
import OutingControls from './OutingControls'
import PlaceLabel from './PlaceLabel'
import { RESPONSE_LEFT, RESPONSE_MAX_WIDTH } from './layout'
import SessionSummary from './SessionSummary'

const CANNED_ANSWERS = [
  { task: 'Thesis chapter outline', minutes: 45 },
  { task: 'Reply to emails', minutes: 15 },
  { task: 'Read a paper', minutes: 30 }
]

export default function HUD() {
  const stage = useStore((s) => s.stage)
  const setStage = useStore((s) => s.setStage)
  const voice = useStore((s) => s.voice)
  const setVoice = useStore((s) => s.setVoice)
  const creatureSpeaking = useStore((s) => s.creatureSpeaking)
  const say = useStore((s) => s.say)
  const setExpression = useStore((s) => s.setExpression)
  const muted = useStore((s) => s.muted)
  const toggleMuted = useStore((s) => s.toggleMuted)
  const regionName = useStore((s) => s.regionName)
  const finishSession = useStore((s) => s.finishSession)
  const summaryOpen = useStore((s) => s.summaryOpen)
  const touchActivity = useStore((s) => s.touchActivity)

  const [holdingSpace, setHoldingSpace] = useState(false)
  const [answerIndex, setAnswerIndex] = useState<number | null>(null)
  const addedToCollection = useRef(false)

  // dialogue beats that open each stage
  useEffect(() => {
    if (stage === 'deskIntro') {
      setExpression('curious')
      const t = setTimeout(() => say("Hi — what should we work on, and how long should I stay?"), 900)
      return () => clearTimeout(t)
    }
    if (stage === 'estimateReached') {
      setExpression('curious')
      // Just the question the plan asks ("完成了吗？"). An earlier version led with "The time we set is up.",
      // which is exactly the "time's up" announcement CLAUDE.md red line 1 rules out.
      say('Did you finish?')
    }
    if (stage === 'ending' && !addedToCollection.current) {
      addedToCollection.current = true
      setExpression('happy')
      say('Thank you for today.')
      finishSession()
    }
  }, [stage])

  // simulated voice: hold Space
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && stage === 'ask') {
        e.preventDefault()
        setHoldingSpace(true)
      }
      touchActivity()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setHoldingSpace(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [stage])

  const confirmAnswer = (i: number) => {
    setAnswerIndex(i)
    const a = CANNED_ANSWERS[i]
    setVoice({ task: a.task, minutes: a.minutes })
    say(`Got it — ${a.task}, about ${a.minutes} minutes.`)
    setExpression('neutral')
    setTimeout(() => {
      say(null)
      setStage('working')
    }, 1600)
  }

  const finishedWorking = () => {
    setExpression('happy')
    say('Nice work today.')
    // Body care is NOT a step here any more: the scheduler (lib/care.ts) asks for water, a look
    // at the distance, a stretch... whenever each is due, all through the session. This is just
    // the end of the work.
    setTimeout(() => {
      say(null)
      setStage('ending')
    }, 1400)
  }

  const beginOvertime = useStore((s) => s.beginOvertime)
  const needMoreTime = () => {
    setExpression('neutral')
    say('Okay, take the time you need.')
    beginOvertime()
    setStage('overtime')
    setTimeout(() => say(null), 1600)
  }

  const showRegionCard = ['deskIntro', 'ask', 'working', 'estimateReached', 'overtime'].includes(stage)

  return (
    <div className="ui-layer">
      {stage === 'descent' && <div className="skip-hint fade-text">move mouse to look around · click to skip</div>}
      {stage === 'descent' && <PlaceLabel />}

      {showRegionCard && (
        <div style={{ position: 'absolute', left: 26, bottom: 26, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ paddingLeft: 6 }}>
            <TerrainOutline />
          </div>
          <div className="panel-soft" style={{ padding: '11px 16px', minWidth: 150 }}>
            <div className="caption" style={{ marginBottom: 3 }}>Today's region</div>
            <div className="fade-text" style={{ fontSize: 13, fontWeight: 450 }}>{regionName}</div>
          </div>
        </div>
      )}

      {creatureSpeaking && !(stage === 'ending' && summaryOpen) && (
        <div
          className="clickable"
          style={{
            position: 'absolute',
            left: '50%',
            top: '20%',
            transform: 'translateX(-50%)',
            maxWidth: 460,
            textAlign: 'center'
          }}
        >
          <div className="panel-glass fade-text" style={{ padding: '13px 22px', fontSize: 15, fontWeight: 400, lineHeight: 1.45 }}>
            {creatureSpeaking}
          </div>
        </div>
      )}

      {stage === 'ask' && (
        <div style={{ position: 'absolute', left: RESPONSE_LEFT, bottom: 64, maxWidth: RESPONSE_MAX_WIDTH }}>
          <div className="pill-group is-column">
            {CANNED_ANSWERS.map((a, i) => (
              <button
                key={a.task}
                className={'clickable pill' + (i === 0 ? ' is-primary' : ' is-quiet')}
                style={{ textAlign: 'left', padding: '11px 20px' }}
                onMouseDown={() => setHoldingSpace(true)}
                onMouseUp={() => {
                  setHoldingSpace(false)
                  confirmAnswer(i)
                }}
              >
                {holdingSpace && answerIndex === null ? '●●● listening' : `“${a.task}, about ${a.minutes} minutes”`}
              </button>
            ))}
          </div>
          <div className="skip-hint" style={{ position: 'static', fontSize: 10, marginTop: 10, letterSpacing: '0.12em' }}>hold space or click a line to speak</div>
        </div>
      )}

      {stage === 'estimateReached' && (
        <ChoiceRow
          left={{ label: 'Finished', onClick: finishedWorking }}
          right={{ label: 'A little more time', onClick: needMoreTime }}
        />
      )}

      {stage === 'overtime' && (
        <div className="pill-group" style={{ position: 'absolute', left: RESPONSE_LEFT, bottom: 84 }}>
          <button className="clickable pill is-primary" onClick={finishedWorking}>
            Finished
          </button>
        </div>
      )}

      {stage === 'ending' && <SessionSummary />}

      {['deskIntro', 'ask', 'working', 'estimateReached', 'overtime'].includes(stage) && (
        <GuidanceLine x={window.innerWidth - 220} y={window.innerHeight - 160} label={voice ? voice.task : 'task'} active={stage === 'ask' || stage === 'deskIntro'} />
      )}

      <CareRequest />
      <LookAround />
      <OutingControls />

      <button className="clickable round-btn" onClick={toggleMuted} style={{ position: 'absolute', top: 18, right: 18 }} title="mute">
        {muted ? '🔇' : '🔊'}
      </button>

      <DemoPanel />
    </div>
  )
}

function ChoiceRow({ left, right }: { left: { label: string; onClick: () => void }; right: { label: string; onClick: () => void } }) {
  return (
    <div className="pill-group" style={{ position: 'absolute', left: RESPONSE_LEFT, bottom: 84 }}>
      <button className="clickable pill is-primary" onClick={left.onClick}>
        {left.label}
      </button>
      <button className="clickable pill" onClick={right.onClick}>
        {right.label}
      </button>
    </div>
  )
}

