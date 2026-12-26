import { ArrowDown, ArrowUp, Cpu, MemoryStick } from 'lucide-react'
import { formatSpeed } from '../lib/format'
import type { Telemetry } from '../lib/types'

export function TelemetryPills({ telemetry }: { telemetry: Telemetry }) {
  const ramPct = telemetry.ramTotalMb > 0 ? (telemetry.ramUsedMb / telemetry.ramTotalMb) * 100 : 0
  const ramTitle = `${(telemetry.ramUsedMb / 1024).toFixed(1)} GB of ${(telemetry.ramTotalMb / 1024).toFixed(0)} GB in use`
  return (
    <div className="telemetry" aria-label="System telemetry">
      <span className="pill" title={`CPU usage: ${telemetry.cpu.toFixed(0)}%`}>
        <Cpu size={13} />
        <span className="num">
          <b>{telemetry.cpu.toFixed(0)}</b>%
        </span>
      </span>
      <span className="pill ram" title={ramTitle}>
        <MemoryStick size={13} />
        <span className="num">
          <b>{ramPct.toFixed(0)}</b>%
        </span>
      </span>
      <span className="pill accent net" title="Network download / upload speed">
        <ArrowDown size={12} />
        <span className="num">{formatSpeed(telemetry.downKbps)}</span>
        <ArrowUp size={12} />
        <span className="num">{formatSpeed(telemetry.upKbps)}</span>
      </span>
    </div>
  )
}
