"""Persistent in-memory FastSim vs OpenModelica FMI/CVODE benchmark."""
import os,subprocess,tempfile,zipfile,xml.etree.ElementTree as ET
from pathlib import Path
root=Path(__file__).resolve().parents[3];src=Path(__file__).resolve().parent
work=Path(tempfile.mkdtemp(prefix='eevl-persistent-bench-')); (work/'Decay.mo').write_text((src/'Decay.mo').read_text())
(work/'fmu.mos').write_text('setCompiler("gcc");setCXXCompiler("g++");getVersion();setCommandLineOptions("--fmuCMakeBuild=false --fmiFlags=s:cvode");loadFile("Decay.mo");buildModelFMU(Decay,version="2.0",fmuType="cs");getErrorString();\n')
build=subprocess.run(['omc','fmu.mos'],cwd=work,text=True,capture_output=True,check=True);print(build.stdout)
if not (work/'Decay.fmu').exists():raise RuntimeError(build.stdout+build.stderr)
with zipfile.ZipFile(work/'Decay.fmu') as z:z.extractall(work/'fmu')
fmu=work/'fmu';xml=ET.parse(fmu/'modelDescription.xml').getroot();guid=xml.attrib['guid']
variables={v.attrib['name']:v.attrib['valueReference'] for v in xml.findall('./ModelVariables/ScalarVariable')}
if variables.get('x')!='0':raise RuntimeError(f"expected x valueReference 0, got {variables}")
flags=(fmu/'resources'/'Decay_flags.json').read_text();
if 'cvode' not in flags:raise RuntimeError('CVODE is not configured: '+flags)
if not os.environ.get('OPENMODELICAHOME'):raise RuntimeError('Set OPENMODELICAHOME to the OpenModelica installation')
headers=Path(os.environ['OPENMODELICAHOME'])/'include/omc/c/fmi'
subprocess.run(['gcc','-O2','-I'+str(headers),str(src/'fmu-bench.c'),'-o',str(work/'bench'),'-ldl','-lm'],check=True)
for i in range(3):
 for command in [['node',str(src/'memory-fast.mjs')],[str(work/'bench'),str(fmu/'binaries/linux64/Decay.so'),guid,(fmu/'resources').as_uri()+'/']]:
  result=subprocess.run(command,cwd=root,text=True,capture_output=True,check=True)
  print('FastSim' if command[0]=='node' else 'OpenModelica',result.stdout.strip(),flush=True)
print('workdir',work)
