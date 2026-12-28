import unicodedata,re,subprocess,io,json,concurrent.futures,urllib.parse
from pathlib import Path
from PIL import Image
src=Path('assets/crests');src.mkdir(exist_ok=True)
regions=dict(zip('Germany England Italy France Spain Portugal Russia Ukraine Austria Belgium Bulgaria Croatia Czech Denmark Greece Israel Netherlands Norway Poland Romania Scotland Serbia Sweden Switzerland Türkiye'.split(),[3,97,104,72,65,154,162,193,15,21,31,52,159,54,78,103,85,142,152,160,62,171,179,180,192]))
def norm(n):
 n=unicodedata.normalize('NFKD',n.lower()).encode('ascii','ignore').decode();return re.sub('[^a-z0-9]','',re.sub(r'\b(afc|fc|cf|ss|as|ac|rc|sc|club|fk|us|calcio|cd|tsv|sv|vfb|bk|if|sk|bsc|ks|vfl|190[0-9]|191[0-9]|189[0-9])\b','',n))
paths=Path('build/paths').read_text().splitlines();files={}
for path in sorted(paths,reverse=True):
 if not path.endswith('.png'):continue
 region=regions.get(path.split('/')[-2].split(' ')[0]);n=norm(Path(path).stem);files.setdefault((region,n),path)
alias={'brighton':'brightonhovealbion','newcastle':'newcastleunited','coventry':'coventrycity','tottenham':'tottenhamhotspur','wolves':'wolverhamptonwanderers','inter':'intermilan','milan':'milan','psg':'parissaintgermain','bayernmunich':'bayernmunich','manchesterutd':'manchesterunited','atletico':'atleticomadrid','leicester':'leicestercity','westham':'westhamunited','leeds':'leedsunited','norwich':'norwichcity','swansea':'swanseacity','sheffieldutd':'sheffieldunited','nottmforest':'nottinghamforest','stoke':'stokecity'}
work={}
for line in Path('build/clubs.tsv').read_text().splitlines():
 _,name,key,region=line.split('\t');n=norm(name);p=files.get((int(region),n)) or files.get((int(region),alias.get(n)))
 if p and key and re.fullmatch('[a-zA-Z0-9_-]+',key):work[key]=p

def get(k):
 dest=src/(k+'.webp');p=work[k];url='https://raw.githubusercontent.com/luukhopman/football-logos/master/'+urllib.parse.quote(p)
 try:
  if not dest.exists():
   b=subprocess.check_output(['curl','-fsSL','--max-time','16','--retry','1',url],stderr=subprocess.DEVNULL);im=Image.open(io.BytesIO(b)).convert('RGBA');im.thumbnail((144,144),Image.Resampling.LANCZOS);im.save(dest,quality=92)
  return (k,p)
 except Exception:return (k,None)
with concurrent.futures.ThreadPoolExecutor(7) as pool:out={k:v for k,v in pool.map(get,work) if v}
# Keep reviewed local entries when refreshing the original online set.
manifest=Path('assets/crests.json')
existing=json.loads(manifest.read_text()) if manifest.exists() else {}
manifest.write_text(json.dumps({**out,**existing},ensure_ascii=False,indent=1))
print(len(out),len(work))
