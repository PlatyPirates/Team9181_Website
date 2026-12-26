"use client";
import { btnSmall } from "./bits";
import { Choice, Pop } from "./fields";
import { TEXT, useTasks, type TextSize } from "./shell";

/** Phones: how big tasks are written. Kept on this device. */
export function TextSizeButton() {
  const { text, setText } = useTasks();
  return (
    <span className="flex md:hidden">
      <Pop label={`Text size: ${TEXT[text].name}. Change`} title="Text size" trigger={<span aria-hidden className={`${btnSmall} inline-flex h-[1.95rem] items-center`}>Aa</span>}>
        {(close) => (Object.keys(TEXT) as TextSize[]).map((k) => (
          <Choice key={k} on={k === text} onClick={() => { setText(k); close(); }}><span style={{ fontSize: TEXT[k].px }}>{TEXT[k].name}</span></Choice>
        ))}
      </Pop>
    </span>
  );
}
