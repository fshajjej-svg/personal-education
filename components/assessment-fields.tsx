import { ASSESSMENT_TYPES, ASSESSMENT_TYPE_LABELS, type Assessment } from "@/lib/types";

export function AssessmentFields({ a }: { a?: Assessment }) {
  return (
    <>
      <div><label className="label">Title</label><input className="input" name="title" defaultValue={a?.title} placeholder="Midterm Exam" required /></div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Type</label>
          <select className="input" name="type" defaultValue={a?.type ?? "quiz"}>
            {ASSESSMENT_TYPES.map((t) => <option key={t} value={t}>{ASSESSMENT_TYPE_LABELS[t]}</option>)}
          </select>
        </div>
        <div><label className="label">Date</label><input className="input" type="date" name="held_on" defaultValue={a?.held_on ?? ""} /></div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div><label className="label">Max score</label><input className="input" type="number" step="0.5" min="0.5" name="max_score" defaultValue={a ? Number(a.max_score) : 100} required /></div>
        <div><label className="label">Pass %</label><input className="input" type="number" min="0" max="100" name="pass_threshold" defaultValue={a ? Number(a.pass_threshold) : 60} required /></div>
        <div><label className="label">CLO target %</label><input className="input" type="number" min="0" max="100" name="clo_target" defaultValue={a ? Number(a.clo_target) : 70} required /></div>
      </div>
      <div><label className="label">Description</label><textarea className="input" name="description" rows={2} defaultValue={a?.description} /></div>
    </>
  );
}
