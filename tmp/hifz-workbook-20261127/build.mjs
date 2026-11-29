import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const folder='D:/NewRQP/tmp/hifz-workbook-20261127';
const outputDir='D:/NewRQP/outputs/hifz-results-20261127';
await fs.mkdir(outputDir,{recursive:true});
const data=JSON.parse(await fs.readFile(`${folder}/source.json`,'utf8'));
const wb=Workbook.create();
const names=['1 Total Only','2 Current Rules','3 Subject Criteria'];
const sheets=names.map(name=>wb.worksheets.add(name));
const start=8,last=start+data.students.length-1;
const palette={ink:'#17324D',muted:'#526477',line:'#CDD8E1',pale:'#F2F6FA'};
const grade=(score)=>`IF(${score}>=95,"A++",IF(${score}>=90,"A+",IF(${score}>=80,"A",IF(${score}>=70,"B+",IF(${score}>=60,"B",IF(${score}>=50,"C+",IF(${score}>=40,"C",IF(${score}>=35,"D+","F"))))))))`;
const link=(col,row)=>`IF('${names[0]}'!${col}${row}="","",'${names[0]}'!${col}${row})`;
const headers=[
 ['Sl. No.','Roll / Admission No.','Student Name','Hifz Evaluation\n(out of 80)','Hifz Portion\n(out of 20)',"Hifz Muraja'a\n(out of 100)",'Total\n(out of 200)','Result','Grade'],
 ['Sl. No.','Roll / Admission No.','Student Name','Evaluation + Portion\n(out of 100)',"Hifz Muraja'a\n(out of 100)",'Total\n(out of 200)','Result','Grade'],
 ['Sl. No.','Roll / Admission No.','Student Name','Hifz Evaluation\n(out of 80)','Evaluation\nResult','Evaluation\nGrade','Hifz Portion\n(out of 20)','Portion Progress',"Hifz Muraja'a\n(out of 100)","Muraja'a\nResult","Muraja'a\nGrade"]
];
const rules=[
 'Pass: total at least 70/200 only. No separate subject or group minimum applies on this sheet.',
 "Pass: Evaluation at least 24/80; Evaluation + Portion at least 35/100; Muraja'a at least 35/100.",
 "Evaluation: pass at 28/80. Portion: below 15 = Below target; 15 to below 20 = Near target; 20 = Target met. Muraja'a: pass at 35/100."
];
for(let i=0;i<3;i++){
 const sheet=sheets[i],end=String.fromCharCode(64+headers[i].length);
 sheet.showGridLines=false; sheet.tabColor=['#17324D','#276578','#6A5B8C'][i];
 sheet.getRange(`A2:${end}${last}`).format.font={name:'Arial',size:10,color:palette.ink};
 sheet.getRange(`A2:${end}${last}`).format.verticalAlignment='center';
 sheet.getRange('A2').values=[[`${data.exam.title} — ${['Total-only results','Current pass rules','Subject criteria'][i]}`]];
 sheet.getRange('A2').format.font={name:'Arial',size:14,bold:true,color:palette.ink};
 sheet.getRange(`A2:${end}2`).format.rowHeight=28;
 sheet.getRange(`A2:${end}2`).format.borders={bottom:{style:'thin',color:palette.line}};
 sheet.getRange('A3').values=[[rules[i]]];
 sheet.getRange('A4').values=[['Grades (%): A++ ≥95, A+ ≥90, A ≥80, B+ ≥70, B ≥60, C+ ≥50, C ≥40, D+ ≥35; failed result = F. Missing marks stay Pending.']];
 sheet.getRange('A5').values=[[`Source: ${data.source} · Saved marks exported 27 Nov 2026 (India).`]];
 sheet.getRange(`A3:${end}5`).format.font={name:'Arial',size:9,color:palette.muted};
 sheet.getRange(`A3:${end}5`).format.rowHeight=20;
 sheet.getRange(`A7:${end}7`).values=[headers[i]];
 sheet.getRange(`A7:${end}7`).format={fill:palette.ink,font:{name:'Arial',size:10,bold:true,color:'#FFFFFF'},horizontalAlignment:'center',verticalAlignment:'center',wrapText:true,rowHeight:44};
 sheet.getRange(`A${start}:${end}${last}`).format.rowHeight=23;
 sheet.getRange(`A${start}:B${last}`).format.horizontalAlignment='center';
 sheet.getRange(`D${start}:${end}${last}`).format.horizontalAlignment='right';
 sheet.getRange(`D${start}:${end}${last}`).setNumberFormat('0.00');
 sheet.getRange(`A2:A${last}`).format.columnWidth=8;
 sheet.getRange(`B2:B${last}`).format.columnWidth=18;
 sheet.getRange(`C2:C${last}`).format.columnWidth=43;
 sheet.getRange(`D2:${end}${last}`).format.columnWidth=i===2?17:21;
 if(i===2)sheet.getRange(`H2:H${last}`).format.columnWidth=21;
 sheet.freezePanes.freezeRows(7);sheet.freezePanes.freezeColumns(3);
 for(let r=start;r<=last;r++)if((r-start)%2===1)sheet.getRange(`A${r}:${end}${r}`).format.fill=palette.pale;
 const table=sheet.tables.add(`A7:${end}${last}`,true,`HifzResults${i+1}`);table.style='TableStyleLight1';table.showFilterButton=true;
}
const s1=sheets[0],s2=sheets[1],s3=sheets[2];
s1.getRange(`A${start}:F${last}`).values=data.students.map((s,i)=>[i+1,s.id,s.name,s.marks.evaluation,s.marks.portion,s.marks.murajaa]);
s1.getRange(`G${start}:I${last}`).formulas=data.students.map((s,i)=>{const r=i+start;return [
 `=IF(COUNT(D${r}:F${r})=3,SUM(D${r}:F${r}),"")`,
 `=IF(G${r}="","Pending",IF(G${r}>=70,"Pass","Fail"))`,
 `=IF(H${r}="Pending","Pending",IF(H${r}="Fail","F",${grade(`G${r}/2`)}))`
];});
s2.getRange(`A${start}:H${last}`).formulas=data.students.map((s,i)=>{const r=i+start;return [
 `='${names[0]}'!A${r}`,`='${names[0]}'!B${r}`,`='${names[0]}'!C${r}`,
 `=IF(COUNT('${names[0]}'!D${r}:E${r})=2,SUM('${names[0]}'!D${r}:E${r}),"")`,
 `=${link('F',r)}`,`=${link('G',r)}`,
 `=IF(OR(D${r}="",E${r}=""),"Pending",IF(AND('${names[0]}'!D${r}>=24,D${r}>=35,E${r}>=35),"Pass","Fail"))`,
 `=IF(G${r}="Pending","Pending",IF(G${r}="Fail","F",${grade(`F${r}/2`)}))`
];});
s3.getRange(`A${start}:K${last}`).formulas=data.students.map((s,i)=>{const r=i+start;return [
 `='${names[0]}'!A${r}`,`='${names[0]}'!B${r}`,`='${names[0]}'!C${r}`,`=${link('D',r)}`,
 `=IF(D${r}="","Pending",IF(D${r}>=28,"Pass","Fail"))`,
 `=IF(E${r}="Pending","Pending",IF(E${r}="Fail","F",${grade(`D${r}/80*100`)}))`,
 `=${link('E',r)}`,`=IF(G${r}="","Pending",IF(G${r}=20,"Target met",IF(G${r}>=15,"Near target","Below target")))`,
 `=${link('F',r)}`,`=IF(I${r}="","Pending",IF(I${r}>=35,"Pass","Fail"))`,
 `=IF(J${r}="Pending","Pending",IF(J${r}="Fail","F",${grade(`I${r}`)}))`
];});
for(const [sheet,cols]of[[s1,['H','I']],[s2,['G','H']],[s3,['E','F','H','J','K']]]){
 for(const col of cols){const range=sheet.getRange(`${col}${start}:${col}${last}`);range.format.horizontalAlignment='center';
 for(const [text,fill,color]of[['Fail','#FDECEC','#9F1E2D'],['F','#FDECEC','#9F1E2D'],['Pending','#FFF4D5','#805C13'],['Below target','#FFF0E5','#8F4F21'],['Near target','#FFF4D5','#805C13'],['Target met','#E7F4ED','#236042']]){
 range.conditionalFormats.add('cellIs',{operator:'equal',formula:`"${text}"`,format:{fill,font:{color,bold:true}}});
 }}
}
wb.recalculate();
const expectedGrade=p=>p>=95?'A++':p>=90?'A+':p>=80?'A':p>=70?'B+':p>=60?'B':p>=50?'C+':p>=40?'C':p>=35?'D+':'F';
function checkRows(){
 const a=s1.getRange(`A${start}:I${last}`).values,b=s2.getRange(`A${start}:H${last}`).values,c=s3.getRange(`A${start}:K${last}`).values;
 for(let i=0;i<data.students.length;i++){
 const {evaluation:v,portion:p,murajaa:m}=data.students[i].marks,complete=[v,p,m].every(n=>n!==null),total=complete?Number((v+p+m).toFixed(10)):null;
 assert.equal(a[i][1],data.students[i].id);assert.equal(a[i][6],total??'');
 const first=complete?total>=70?'Pass':'Fail':'Pending',current=complete?(v>=24&&v+p>=35&&m>=35?'Pass':'Fail'):'Pending';
 assert.equal(a[i][7],first);assert.equal(b[i][6],current);assert.equal(a[i][8],first==='Pending'?'Pending':first==='Fail'?'F':expectedGrade(total/2));
 assert.equal(b[i][7],current==='Pending'?'Pending':current==='Fail'?'F':expectedGrade(total/2));
 assert.equal(c[i][4],v===null?'Pending':v>=28?'Pass':'Fail');assert.equal(c[i][7],p===null?'Pending':p===20?'Target met':p>=15?'Near target':'Below target');
 assert.equal(c[i][9],m===null?'Pending':m>=35?'Pass':'Fail');
 assert.equal(c[i][5],v===null?'Pending':v<28?'F':expectedGrade(v/80*100));assert.equal(c[i][10],m===null?'Pending':m<35?'F':expectedGrade(m));
 }
 return {totalOnlyPass:a.filter(r=>r[7]==='Pass').length,currentRulesPass:b.filter(r=>r[6]==='Pass').length,pending:a.filter(r=>r[7]==='Pending').length};
}
console.log(JSON.stringify({verified:checkRows(),students:data.students.length}));
// Exercise linked formula behavior, including the distinct rules, and restore real marks.
const original=s1.getRange('D8:F8').values;
for(const [v,p,m,current,evalPass,portion]of[[24,11,35,'Pass','Fail','Below target'],[26,9,35,'Pass','Fail','Below target'],[23,12,35,'Fail','Fail','Below target'],[28,15,35,'Pass','Pass','Near target'],[80,20,100,'Pass','Pass','Target met'],[0,0,0,'Fail','Fail','Below target']]){
 s1.getRange('D8:F8').values=[[v,p,m]];wb.recalculate();assert.equal(s2.getRange('G8').values[0][0],current);assert.equal(s3.getRange('E8').values[0][0],evalPass);assert.equal(s3.getRange('H8').values[0][0],portion);
}
s1.getRange('D8:F8').values=original;wb.recalculate();checkRows();
const errors=await wb.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!',options:{useRegex:true,maxResults:30},summary:'Formula errors'});
console.log(errors.ndjson);
console.log((await wb.inspect({kind:'table',range:`'${names[1]}'!A7:H11`,include:'values,formulas',tableMaxRows:5,tableMaxCols:8,maxChars:2000})).ndjson);
for(let i=0;i<3;i++){const preview=await wb.render({sheetName:names[i],range:`A1:${i===0?'I':i===1?'H':'K'}15`,scale:1.5,format:'png'});await fs.writeFile(`${folder}/preview-${i+1}.png`,new Uint8Array(await preview.arrayBuffer()));}
const output=await SpreadsheetFile.exportXlsx(wb);await output.save(`${outputDir}/Hifz Exam Results - Three Criteria.xlsx`);
console.log(JSON.stringify({file:`${outputDir}/Hifz Exam Results - Three Criteria.xlsx`,summary:checkRows()}));
