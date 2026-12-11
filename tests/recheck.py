from helpers import Session
m = Session(390, 800, mobile=True); m.open(); m.login('Владелец')
for n, h in [('payments', '#/payments'), ('reports', '#/reports'), ('housekeeping', '#/housekeeping')]:
    m.goto(h); m.shot(f'm-{n}')
m.report(); m.close()
d = Session(1280, 860); d.open(); d.login('Владелец')
d.goto('#/payments'); d.shot('d-payments'); d.goto('#/reports'); d.shot('d-reports')
d.report(); d.close()
from PIL import Image
names=['m-payments','m-reports','m-housekeeping']
ims=[Image.open(f'shots/{n}.png').convert('RGB') for n in names]
w=int(ims[0].width*0.5); h=int(ims[0].height*0.5)
M=Image.new('RGB',(w*3,h),'white')
for i,im in enumerate(ims): M.paste(im.resize((w,h),Image.LANCZOS),(i*w,0))
M.save('shots/mont-m3.png')
