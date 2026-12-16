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
int main(int argc,char**argv){if(argc!=5){fprintf(stderr,"usage: lib guid resources-uri output-csv\n");return 1;}
void*lib=dlopen(argv[1],RTLD_NOW|RTLD_LOCAL);if(!lib){fprintf(stderr,"%s\n",dlerror());return 1;}
LOAD(Instantiate);LOAD(SetupExperiment);LOAD(EnterInitializationMode);LOAD(ExitInitializationMode);LOAD(DoStep);LOAD(GetReal);LOAD(Reset);LOAD(Terminate);LOAD(FreeInstance);
fmi2CallbackFunctions cb={logger,calloc,free,NULL,NULL};fmi2Component c=Instantiate("bench",fmi2CoSimulation,argv[2],argv[3],&cb,fmi2False,fmi2False);if(!c)return 2;
static double data[501][8];double ts[41],init[41],sim[41];fmi2ValueReference vr[8]={10,11,12,18,19,20,17,4};
for(int j=0;j<61;j++) {double begin=now();if(j)OK(Reset(c));OK(SetupExperiment(c,fmi2True,1e-10,0,fmi2True,.001));OK(EnterInitializationMode(c));OK(ExitInitializationMode(c));double initEnd=now();OK(GetReal(c,vr,8,data[0]));for(int i=0;i<500;i++){OK(DoStep(c,i*0.000002,0.000002,fmi2True));OK(GetReal(c,vr,8,data[i+1]));}double end=now();if(j>=20){int k=j-20;init[k]=(initEnd-begin)*1000;sim[k]=(end-initEnd)*1000;ts[k]=(end-begin)*1000;}}
qsort(init,41,sizeof(double),cmp);qsort(sim,41,sizeof(double),cmp);qsort(ts,41,sizeof(double),cmp);printf("{\"init_ms\":%.9f,\"sim_ms\":%.9f,\"total_ms\":%.9f}\n",init[20],sim[20],ts[20]);
FILE *fp=fopen(argv[4],"w");if(!fp)return 2;fprintf(fp,"time,ia,ib,ic,va,vb,vc,torque,wm\n");for(int k=0;k<=500;k++){fprintf(fp,"%.17g",k*0.000002);for(int j=0;j<8;j++)fprintf(fp,",%.17g",data[k][j]);fputc('\n',fp);}fclose(fp);
OK(Terminate(c));FreeInstance(c);dlclose(lib);return 0;}
