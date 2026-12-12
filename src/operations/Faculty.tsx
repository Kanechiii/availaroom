import type { AcademicInstructor } from "./model";
import { departments, subjects } from "./subjects";

export function DepartmentField({value,change,optional}:{value:string;optional?:boolean;change:(value:string)=>void}){
  return <label>Department<select data-academic-department value={value} onChange={e=>change(e.target.value)}>
    {optional&&<option value="">Select a department</option>}
    {departments.map(name=><option key={name}>{name}</option>)}
  </select></label>;
}

export function SubjectOptions({department}:{department:string}){
  return <datalist id="campus-subjects">
    {(!department||department===departments[0]) && subjects.map(s=><option key={s.code} value={s.code+" · "+s.title}/>)}
  </datalist>;
}

export function Faculty({person,department,section}:{person:AcademicInstructor;department?:string;section?:string|null}){
  const initials=person.display_name.trim().split(/\s+/).slice(-2).map(part=>part[0]).join("");
  return <div className="ops-faculty">
    <span aria-hidden="true">{initials}</span>
    <div><strong>{person.display_name}</strong>{department&&<small>{department}</small>}
      {person.email&&<small>{person.email}</small>}</div>
    {section&&<b>{section}</b>}
  </div>;
}
