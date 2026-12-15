import { AfterViewInit, Component, ElementRef, EventEmitter, OnDestroy, Output, ViewChild, signal } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'app-receive-scanner', imports:[Icon],
  template:`
    <div class="overlay" (click)="close()" (keydown.escape)="close()">
      <div class="modal narrow" role="dialog" aria-modal="true" aria-label="مسح باركود الاستلام" (click)="$event.stopPropagation()">
        <div class="modal-head"><h3>مسح باركود الاستلام</h3><button #closeButton type="button" class="icon-btn" (click)="close()" aria-label="إغلاق الكاميرا"><app-icon name="close" [size]="16" /></button></div>
        <div class="modal-body">
          <video #cameraVideo autoplay playsinline muted></video>
          @if (error()) { <p class="small error" role="alert">{{ error() }}</p> }
          @else { <p class="small muted" role="status">وجّه الكاميرا على باركود عبوة واحدة.</p> }
        </div>
        <div class="modal-foot"><button type="button" class="btn ghost" (click)="close()">رجوع للبحث</button></div>
      </div>
    </div>
  `,
  styles:[`video{display:block;width:100%;aspect-ratio:4/3;object-fit:contain;background:#0f172a;border-radius:10px} p{margin-top:8px}.error{color:#b91c1c}`],
})
export class ReceiveScanner implements AfterViewInit, OnDestroy {
  @ViewChild('cameraVideo',{static:true}) private video!:ElementRef<HTMLVideoElement>;
  @ViewChild('closeButton',{static:true}) private closeButton!:ElementRef<HTMLButtonElement>;
  @Output() readCode=new EventEmitter<string>();
  @Output() dismissed=new EventEmitter<void>();
  readonly error=signal('');
  private stream?:MediaStream;
  private controls?:{stop:()=>void};
  private done=false;

  ngAfterViewInit():void { this.closeButton.nativeElement.focus();void this.start(); }
  ngOnDestroy():void { this.stop(); }
  close():void {this.stop();this.dismissed.emit();}

  private stop():void {
    this.done=true;
    this.controls?.stop();
    this.stream?.getTracks().forEach(t=>t.stop());
    if(this.video) this.video.nativeElement.srcObject=null;
  }

  private async start():Promise<void> {
    if(!navigator.mediaDevices?.getUserMedia) {this.error.set('الكاميرا مش متاحة هنا. تقدر تكتب أو تدخل الباركود من جهاز المسح.');return;}
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
      if(this.done){stream.getTracks().forEach(t=>t.stop());return;}
      this.stream=stream;
      const {BrowserMultiFormatReader}=await import('@zxing/browser');
      if(this.done)return;
      const reader=new BrowserMultiFormatReader();
      const controls=await reader.decodeFromStream(stream,this.video.nativeElement,(result,_issue,scanner)=>{
        const value=result?.getText()?.trim();
        if(!value||this.done)return;
        scanner.stop();
        this.stop();
        this.readCode.emit(value);
      });
      if(this.done) controls.stop();
      else this.controls=controls;
    } catch(e) {
      if(this.done)return;
      this.stream?.getTracks().forEach(t=>t.stop());
      const denied=(e as {name?:string})?.name==='NotAllowedError';
      this.error.set(denied?'إذن الكاميرا مرفوض. تقدر تكتب الباركود أو تدخل بالاسم.':'مش قادر أفتح أو أقرأ الكاميرا. تقدر تكتب الباركود أو تدخل بالاسم.');
    }
  }
}
