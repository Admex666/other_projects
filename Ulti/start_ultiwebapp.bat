@echo off
setlocal
cd /d "%~dp0ulti-webapp"

if not exist "node_modules" (
    echo Telepites: node_modules nem talalhato, npm install futtatasa...
    call npm install
    if errorlevel 1 (
        echo Hiba az npm install soran!
        pause
        exit /b 1
    )
)

echo Szabad port keresese (3000-tol)...
for /f %%p in ('node -e "const net=require('net');function find(p){const s=net.createServer();s.once('error',()=>find(p+1));s.once('listening',()=>s.close(()=>console.log(p)));s.listen(p);}find(3000);"') do set "PORT=%%p"

if "%PORT%"=="" (
    echo Nem sikerult szabad portot talalni.
    pause
    exit /b 1
)

echo Ulti Webapp inditasa a(z) %PORT% porton (LAN + localhost)... (varakozas a szerver keszenletere)

node -e "const{spawn}=require('child_process'),http=require('http'),os=require('os'),port=process.env.PORT,child=spawn('cmd.exe',['/c','npm','run','dev','--','-H','0.0.0.0','-p',port],{stdio:['inherit','pipe','pipe'],env:{...process.env,PORT:port}});let ready=false;const buf=[];function getLanIp(){const nets=os.networkInterfaces();for(const name of Object.keys(nets)){for(const n of nets[name]||[]){if(n.family==='IPv4'&&!n.internal)return n.address;}}return null;}function done(){if(ready)return;ready=true;const lan=getLanIp();console.log('\n==========================================\n  Ulti Webapp elindult!\n  Helyi gep:    http://localhost:'+port+(lan?'\n  LAN (halozat): http://'+lan+':'+port:'')+'\n  Gyakorlo mod: http://localhost:'+port+'/practice\n==========================================\n');buf.forEach(t=>process.stdout.write(t));buf.length=0;}child.stdout.on('data',c=>{const t=c.toString();if(ready)process.stdout.write(t);else if(!/localhost:\d+|0\.0\.0\.0:\d+/i.test(t))buf.push(t);});child.stderr.on('data',c=>process.stderr.write(c.toString()));const timer=setInterval(()=>{if(ready)return clearInterval(timer);const req=http.get({host:'127.0.0.1',port:Number(port),path:'/',timeout:1000},res=>{res.resume();clearInterval(timer);done();});req.on('error',()=>{});req.on('timeout',()=>req.destroy());},500);process.on('SIGINT',()=>{clearInterval(timer);child.kill('SIGINT');});child.on('exit',code=>{clearInterval(timer);process.exit(code||0);});"

if errorlevel 1 (
    echo.
    echo A szerver hibaval allt le.
    pause
)
