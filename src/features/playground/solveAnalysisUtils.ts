import {
  AlertOctagon,
  CheckCircle2,
  Gem,
  Glasses,
  Hourglass,
  Waves,
} from 'lucide-react';
import type {
  HabitFindingRecord,
  PhaseBreakdownRecord,
  PhaseQualityTag,
} from '../../modules/storage-backup';

export interface StepColumnEntry {
  key: string;
  idx: number;
  phase: PhaseBreakdownRecord;
  isCross: boolean;
  recogMs: number;
  execMs: number;
  cumulativeMs: number;
  shortCaseName: string | null;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} ngày trước`;
  return new Date(timestamp).toLocaleDateString('vi-VN');
}

export function getPhaseColor(phase: PhaseBreakdownRecord['phase'], idx = 0): string {
  if (phase === 'Cross') return '#825FB0';
  if (phase.startsWith('F2L')) return idx % 2 === 0 ? '#5450A0' : '#6763B8';
  if (phase === 'OLL') return '#3A82C2';
  return '#42A88E';
}

export function getPhasePausedColor(phase: PhaseBreakdownRecord['phase']): string {
  if (phase === 'Cross') return '#3B2B4F';
  if (phase.startsWith('F2L')) return '#282846';
  if (phase === 'OLL') return '#1A3B57';
  return '#1E4C40';
}

export interface QualityMeta {
  label: string;
  icon: typeof CheckCircle2;
  pillCls: string;
  calloutCls: string;
  iconCls: string;
  textCls: string;
}

export const QUALITY_META: Record<Exclude<PhaseQualityTag, 'neutral'>, QualityMeta> = {
  optimal: {
    label: 'OPTIMAL',
    icon: CheckCircle2,
    pillCls: 'bg-[#16281F] border-[#1ABE57]/30 text-[#48CB79]',
    calloutCls: 'bg-[#15241C] border-[#1ABE57]/20',
    iconCls: 'text-[#48CB79]',
    textCls: 'text-[#B8ECC8]',
  },
  brilliant: {
    label: 'BRILLIANT',
    icon: Gem,
    pillCls: 'bg-[#24232A] border-[#B492FA]/30 text-[#C4AEF9]',
    calloutCls: 'bg-[#232030] border-[#B492FA]/22',
    iconCls: 'text-[#B492FA]',
    textCls: 'text-[#DDD0FC]',
  },
  smooth: {
    label: 'SMOOTH',
    icon: Waves,
    pillCls: 'bg-[#1D2228] border-[#78ADDE]/30 text-[#7CBDFA]',
    calloutCls: 'bg-[#1A2430] border-[#78ADDE]/22',
    iconCls: 'text-[#78ADDE]',
    textCls: 'text-[#C6E0FA]',
  },
  predicted: {
    label: 'PREDICTED',
    icon: Glasses,
    pillCls: 'bg-[#202236] border-[#979DFE]/30 text-[#979DFE]',
    calloutCls: 'bg-[#1E2034] border-[#979DFE]/22',
    iconCls: 'text-[#979DFE]',
    textCls: 'text-[#C9CEFE]',
  },
  fumble: {
    label: 'FUMBLE',
    icon: Hourglass,
    pillCls: 'bg-[#25201E] border-[#FA8C38]/30 text-[#FA8C38]',
    calloutCls: 'bg-[#251F1B] border-[#FA8C38]/22',
    iconCls: 'text-[#FA8C38]',
    textCls: 'text-[#FBD0A8]',
  },
  blunder: {
    label: 'BLUNDER',
    icon: AlertOctagon,
    pillCls: 'bg-[#2B1B1D] border-[#EB4747]/30 text-[#E55656]',
    calloutCls: 'bg-[#27181A] border-[#EB4747]/22',
    iconCls: 'text-[#E55656]',
    textCls: 'text-[#F6B8B8]',
  },
};

export function getCoachingMessage(
  phase: PhaseBreakdownRecord,
  finding?: HabitFindingRecord,
): string | null {
  const recogSec = (phase.recognitionMs / 1000).toFixed(2);
  const fluency = phase.fluencyPct ?? 100;

  if (finding?.verdict === 'habit_drift') {
    if (finding.stmDelta > 0) {
      return `Xoay dư +${finding.stmDelta} bước so với công thức đã lưu (${finding.actualStm} vs ${finding.savedAlgStm} STM) — dễ bị xoay theo quán tính cũ.`;
    }
    return `Chậm hơn +${(Math.max(0, finding.timeDeltaMs) / 1000).toFixed(2)}s so với tốc độ chuẩn — nên drill tăng tốc phản xạ.`;
  }

  switch (phase.qualityTag) {
    case 'predicted':
      return `Lookahead xuất sắc — hầu như không mất thời gian nhận diện bước này (${recogSec}s).`;
    case 'smooth':
      return `Nhịp xoay rất mượt mà và ổn định xuyên suốt bước này (${fluency}% fluency).`;
    case 'brilliant':
      return phase.phase === 'Cross' && phase.phaseMerged
        ? `X-Cross ấn tượng! Bạn hoàn thành Cross kết hợp ghép sẵn cặp F2L trong ${phase.stm} STM.`
        : phase.phaseMerged
          ? `Multislot xuất sắc! Bạn giải gộp nhiều cặp F2L cùng lúc chỉ trong ${phase.stm} STM.`
          : 'Xuất sắc! Bạn giải tối ưu vượt chuẩn hoặc kết hợp bước cực gọn.';
    case 'optimal':
      return `Giải chuẩn xác và gọn bước (${phase.stm} STM · ${phase.tps.toFixed(2)} TPS).`;
    case 'fumble':
      return phase.recognitionMs >= 700
        ? `Bị khựng nhận diện ${recogSec}s ở đầu bước — nên luyện nhận diện case này.`
        : `Nhịp xoay chưa đều (${fluency}% fluency) — thử tập lại cho mượt tay hơn.`;
    case 'blunder':
      return `Bước này tốn ${phase.stm} STM, nhiều hơn mức tối ưu đáng kể.`;
    default:
      return null;
  }
}
