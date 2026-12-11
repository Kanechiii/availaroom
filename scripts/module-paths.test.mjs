import {readdirSync} from "node:fs";
import {join,relative} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

const root=fileURLToPath(new URL("../src/",import.meta.url));
const moduleExtension=/\.(?:mjs|js|mts|ts|jsx|tsx|json)$/i;

function sourceFiles(dir){
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const path=join(dir,entry.name);
    return entry.isDirectory()?sourceFiles(path):entry.isFile()?[relative(root,path)]:[];
  });
}

// Vite tries multiple extensions for extensionless imports. On Windows,
// a case-insensitive lookup can select the wrong module before the JSX file.
function collisions(paths){
  const groups=new Map();
  for(const path of paths){
    if(!moduleExtension.test(path))continue;
    const stem=path.replaceAll("\\","/").replace(moduleExtension,"").toLowerCase();
    const matches=groups.get(stem)??[];
    matches.push(path);
    groups.set(stem,matches);
  }
  return [...groups.values()].filter(matches=>matches.length>1);
}

test("case-folded extensionless module stems detect the former Windows collision",()=>{
  assert.deepEqual(collisions(["operations/CampusMap.tsx","operations/campusMap.ts"]),
    [["operations/CampusMap.tsx","operations/campusMap.ts"]]);
  assert.deepEqual(collisions(["operations/CampusMap.tsx","operations/campus-map-utils.ts"]),[]);
  assert.deepEqual(collisions(["a/Panel.tsx","b/Panel.ts"]),[]);
});
test("source modules have unambiguous extensionless names on Windows and Linux",()=>{
  const conflicts=collisions(sourceFiles(root));
  assert.deepEqual(conflicts,[],"Ambiguous source module stems: "+JSON.stringify(conflicts));
});
