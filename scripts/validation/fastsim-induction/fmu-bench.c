#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <stdarg.h>
#include <string.h>
#include <math.h>
#include <time.h>
#include <dlfcn.h>
#include "fmi2Functions.h"
static void logger(fmi2ComponentEnvironment env, fmi2String instance, fmi2Status status, fmi2String cat, fmi2String msg, ...) {(void)env;(void)instance;(void)cat;if(status>=fmi2Error) {va_list ap;va_start(ap,msg);vfprintf(stderr,msg,ap);fputc('\n',stderr);va_end(ap);}}
static int cmp(const void*a,const void*b){double x=*(const double*)a,y=*(const double*)b;return (x>y)-(x<y);}
static double now(void){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec+t.tv_nsec*1e-9;}
#define LOAD(name) fmi2##name##TYPE *name=dlsym(lib,"fmi2" #name);if(!name){fprintf(stderr,"missing %s\n",#name);return 1;}
#define OK(expr) do{fmi2Status s=(expr);if(s>fmi2Warning){fprintf(stderr,"error %d at line %d\n",s,__LINE__);return 1;}}while(0)
int main(int argc,char**argv){if(argc!=4){fprintf(stderr,"usage: lib guid resources-uri\n");return 1;}
void*lib=dlopen(argv[1],RTLD_NOW|RTLD_LOCAL);if(!lib){fprintf(stderr,"%s\n",dlerror());return 1;}
LOAD(Instantiate);LOAD(SetupExperiment);LOAD(EnterInitializationMode);LOAD(ExitInitializationMode);LOAD(DoStep);LOAD(GetReal);LOAD(Reset);LOAD(Terminate);LOAD(FreeInstance);
fmi2CallbackFunctions cb={logger,calloc,free,NULL,NULL};fmi2Component c=Instantiate("bench",fmi2CoSimulation,argv[2],argv[3],&cb,fmi2False,fmi2False);if(!c)return 2;
static double data[10001];double ts[41],init[41],sim[41];fmi2ValueReference vr=0;
for(int j=0;j<61;j++) {double begin=now();if(j)OK(Reset(c));OK(SetupExperiment(c,fmi2True,1e-11,0,fmi2True,1));OK(EnterInitializationMode(c));OK(ExitInitializationMode(c));double initEnd=now();OK(GetReal(c,&vr,1,&data[0]));for(int i=0;i<10000;i++){OK(DoStep(c,i*0.0001,0.0001,fmi2True));OK(GetReal(c,&vr,1,&data[i+1]));}double end=now();if(j>=20){int k=j-20;init[k]=(initEnd-begin)*1000;sim[k]=(end-initEnd)*1000;ts[k]=(end-begin)*1000;}}
double peak=0,sq=0;for(int i=0;i<=10000;i++){double e=fabs(data[i]-exp(-100*i*.0001));if(e>peak)peak=e;sq+=e*e;}
qsort(init,41,sizeof(double),cmp);qsort(sim,41,sizeof(double),cmp);qsort(ts,41,sizeof(double),cmp);printf("{\"runs\":41,\"warmups\":20,\"init_ms\":%.9f,\"sim_ms\":%.9f,\"total_ms\":%.9f,\"max_error\":%.12g,\"rms_error\":%.12g,\"final\":%.12g}\n",init[20],sim[20],ts[20],peak,sqrt(sq/10001),data[10000]);OK(Terminate(c));FreeInstance(c);dlclose(lib);return 0;}
