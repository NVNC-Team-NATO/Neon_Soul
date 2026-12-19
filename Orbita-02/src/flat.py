"""Read the original .blend with --disable-autoexec; write only the v2 packed scene."""
import bpy, re, struct, json, base64
from pathlib import Path
from collections import Counter
from mathutils import Vector
here=Path(__file__).resolve().parent
assets=here.parent.parent/'Zaobo-Orbita-Garden'
palette=dict(re.findall(r"(\w+)='([A-Fa-f0-9]{6})'",(assets/'scripts/paint.py').read_text('utf-8')))
palette['return']=palette['returnwall']
raw=(assets/'Orbita-Open.glb').read_bytes()
info=json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
names=[m['name'] for m in info['meshes']]
groups=[[] for n in range(20)]
omitted=[]
for index,n in enumerate(names):
    for ob in bpy.data.objects[n].children:
        if ob.type!='MESH': continue
        key=ob.name
        if key.startswith(('Open •','Ceiling','Wall_East','Return seam','Cove E','Baseboard_East')):continue
        if key.startswith('Bedding • cushion'):
            omitted.append(key)
            continue
        j=index
        if key.startswith('Sky •'):
            j=18 if 'Cumulus' in key else 19 if 'Grove' in key or 'ivy' in key else 16
        if key.startswith('Lounge • cushion'):j=17
        groups[j].append(ob)
assert len(omitted)==1 and len(groups[17])==1 and groups[18] and groups[19], (omitted, [len(g) for g in groups])
names+=['skyline','cushion','clouds','foliage']
def packed(geom,idx):
    vb=bytearray()
    ib=bytearray()
    for ob in geom:
        mesh=ob.data
        mesh.calc_loop_triangles()
        mat=ob.matrix_world
        rgb=bytes.fromhex(palette[ob['pigment']])
        offset=len(vb)//16
        for v in mesh.vertices:
            xyz=mat @ v.co
            if idx==17:xyz=xyz-Vector((1.105,-.585,.014))
            vb.extend(struct.pack('<fff',*xyz)+rgb+b'\xff')
        for tri in mesh.loop_triangles:
            if tri.area>1e-11:ib.extend(struct.pack('<HHH',*(offset+i for i in tri.vertices)))
    print(names[idx],len(geom),len(vb)//16,len(ib)//6)
    return dict(name=names[idx],v=base64.b64encode(vb).decode(),i=base64.b64encode(ib).decode())
data=[packed(g,i) for i,g in enumerate(groups)]
(here/'scene.json').write_text(json.dumps(data,separators=(',',':')),'utf-8')
