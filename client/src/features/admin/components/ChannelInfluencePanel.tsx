import { ChevronDown } from "lucide-react";
import { getChannelEntityDescription, getChannelEntityTitle, getChannelModeLabel } from "../admin-model";
import type { AdminChannelTab as ChannelTab } from "../admin-types";
import { CompetencyHorizontalImpactChart, type CompetencyImpactDatum } from "./CompetencyHorizontalImpactChart";

export function ChannelInfluencePanel({
  entity,
  mode,
  data,
}: {
  entity: any;
  mode: ChannelTab;
  data: CompetencyImpactDatum[];
}) {
  return (
    <div className="min-w-0 rounded-xl border border-[#2a3a4e] bg-[#141c2bcc] p-4 2xl:sticky 2xl:top-4 2xl:max-h-[calc(100vh-2rem)] 2xl:overflow-y-auto 2xl:overflow-x-hidden 2xl:pr-3 scrollbar-thin">
      <div className="text-sm font-semibold text-white">Влияние выбранного сигнала</div>
      <div className="mt-1 text-xs leading-relaxed text-[#8aa2c4]">
        Канальные события тоже оценивают компетенции через варианты ответа. Этот блок показывает, какой профиль формирует выбранный сигнал.
      </div>
      <div className="flex items-center justify-center gap-1 py-1 text-[10px] text-[#64748B] 2xl:hidden">
        <ChevronDown className="h-3 w-3" />
        <span>Прокрутите для подробностей</span>
      </div>
      {entity ? (
        <>
          <div className="mt-3 rounded-xl border border-[#243244] bg-[#101826]/70 p-3">
            <div className="text-xs uppercase tracking-[0.18em] text-[#6fa0ff]">
              {getChannelModeLabel(mode)} • {entity.id || "Новый сигнал"}
            </div>
            <div className="mt-1 text-sm font-semibold text-white">{getChannelEntityTitle(entity, mode)}</div>
            <div className="mt-2 line-clamp-4 text-[11px] leading-relaxed text-[#8aa2c4]">
              {getChannelEntityDescription(entity, mode) || "Описание сигнала пока не заполнено."}
            </div>
          </div>
          <div className="mt-4">
            <CompetencyHorizontalImpactChart
              data={data}
              series={[{ key: "value", label: "Влияние", color: "#00d4aa" }]}
            />
          </div>
          <div className="mt-4 rounded-xl border border-[#243244] bg-[#101826]/70 p-3 text-[11px] leading-relaxed text-[#c7d3e7]">
            Значения считаются как среднее влияние всех вариантов ответа по каждой компетенции. Если компетенция не заполнена в вариантах, она не появится в итоговом профиле сигнала.
          </div>
        </>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-[#31455f] bg-[#101826]/60 px-4 py-6 text-center text-sm text-[#8aa2c4]">
          Выберите сигнал слева, чтобы увидеть его влияние на компетенции.
        </div>
      )}
    </div>
  );
}
