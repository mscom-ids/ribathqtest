import json, zipfile, xml.etree.ElementTree as ET
from pathlib import Path
folder=Path('D:/NewRQP/tmp/hifz-workbook-20261127')
target=Path('D:/NewRQP/outputs/hifz-results-20261127/Hifz Exam Results - Three Criteria.xlsx')
source=json.loads((folder/'source.json').read_text())
ns={'x':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(target) as z:
    workbook=ET.fromstring(z.read('xl/workbook.xml'))
    assert [s.attrib['name'] for s in workbook.find('x:sheets',ns)]==['1 Total Only','2 Current Rules','3 Subject Criteria']
    shared=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        shared=[''.join(node.itertext()) for node in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('x:si',ns)]
    def read_sheet(index):
        root=ET.fromstring(z.read(f'xl/worksheets/sheet{index}.xml'))
        cells={c.attrib['r']:c for c in root.findall('.//x:sheetData/x:row/x:c',ns)}
        def value(ref):
            cell=cells.get(ref)
            if cell is None:return None
            v=cell.find('x:v',ns)
            if cell.attrib.get('t')=='inlineStr':return ''.join(cell.find('x:is',ns).itertext())
            if v is None:return '' if cell.attrib.get('t')=='str' else None
            if cell.attrib.get('t')=='s':return shared[int(v.text)]
            if cell.attrib.get('t') in ['str','e']:return v.text or ''
            return float(v.text) if v.text else None
        pane=root.find('x:sheetViews/x:sheetView/x:pane',ns)
        assert pane is not None and pane.attrib.get('ySplit')=='7' and pane.attrib.get('xSplit')=='3',pane.attrib
        assert len(root.findall('x:tableParts/x:tablePart',ns))==1
        return cells,value
    sheets=[read_sheet(i) for i in [1,2,3]]
    for i,student in enumerate(source['students'],8):
        marks=student['marks'];v,p,m=[marks[k] for k in ['evaluation','portion','murajaa']]
        complete=all(n is not None for n in [v,p,m])
        total=round(v+p+m,10) if complete else None
        for cells,read in sheets:assert read(f'B{i}')==student['id']
        for col,mark in zip('DEF',[v,p,m]):assert sheets[0][1](f'{col}{i}')==mark
        assert sheets[0][1](f'G{i}')==(total if complete else '')
        assert sheets[0][1](f'H{i}')==('Pass' if total>=70 else 'Fail') if complete else sheets[0][1](f'H{i}')=='Pending'
        current=('Pass' if v>=24 and v+p>=35 and m>=35 else 'Fail') if complete else 'Pending'
        assert sheets[1][1](f'G{i}')==current
        assert sheets[2][1](f'E{i}')==('Pending' if v is None else 'Pass' if v>=28 else 'Fail')
        assert sheets[2][1](f'H{i}')==('Pending' if p is None else 'Target met' if p==20 else 'Near target' if p>=15 else 'Below target')
        assert sheets[2][1](f'J{i}')==('Pending' if m is None else 'Pass' if m>=35 else 'Fail')
        for cells,cols in [(sheets[0][0],'GHI'),(sheets[1][0],'DEFGH'),(sheets[2][0],'DEFGHIJK')]:
            for col in cols:assert cells[f'{col}{i}'].find('x:f',ns) is not None
    assert len([name for name in z.namelist() if name.startswith('xl/tables/') and name.endswith('.xml')])==3
print(f'Export verified: 3 sheets, {len(source["students"])} students, formula caches and references, filters, and frozen rows/columns. File size {target.stat().st_size:,} bytes.')
