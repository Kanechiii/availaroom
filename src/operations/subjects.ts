export const departments = [
  "College of Computer Science",
  "College of Education",
  "College of Accountancy",
  "College of Engineering",
];

export const subjects = [
  { code:"CC104", title:"Data Structure and Algorithm" },
  { code:"NET101", title:"Networking 1" },
  { code:"IS106", title:"IS Project Management" },
  { code:"PF101", title:"Object-Oriented Programming" },
  { code:"MS101", title:"Discrete Mathematics" },
  { code:"CC105", title:"Information Management" },
  { code:"TECHNO1", title:"Technopreneurship" },
];

const separator = " · ";
// The existing publication RPC stores one searchable course label. Keep the
// teaching department with each assignment, including cross-college classes.
export function courseLabel(value:string,department:string){
  const input=value.trim();
  if (!input) return "";
  const subject=(!department||department===departments[0]) && subjects.find(s=>
    [s.code,s.title].some(v=>v.toLowerCase()===input.toLowerCase()));
  const title=subject ? subject.code+separator+subject.title : input;
  return department ? title+separator+department : title;
}

export function courseDetails(course:string){
  const department=departments.find(d=>course.endsWith(separator+d));
  const label=department ? course.slice(0,-(department.length+separator.length)) : course;
  const subject=subjects.find(s=>label===s.code+separator+s.title);
  return {department,code:subject?.code,title:subject?.title??label,label};
}
