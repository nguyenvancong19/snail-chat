'use client';

import { Dialog } from './forms.jsx';
import { Button } from './ui.jsx';
import { useDisplayLocale } from '../lib/display-locale.jsx';
import './ghn-connection-guide.css';

const steps=[
  {title:'Lấy Shop ID',text:'Đăng nhập GHN, chọn đúng cửa hàng ở thanh trên cùng. Sao chép dãy số trước dấu gạch ngang. Ví dụ trong ảnh minh họa là 1234567.',
   image:'shop-id',width:333,height:65,alt:'Dãy số Shop ID được khoanh ở đầu bộ chọn cửa hàng'},
  {title:'Mở trang Token API',text:'Ngay tại trang chủ GHN, bấm vào ảnh đại diện trên thanh bên trái. Vào Bảo mật, rồi bấm Quản lý để mở trang Token API.',
   image:'account',width:90,height:82,alt:'Ảnh đại diện trên thanh bên trái của GHN được khoanh tròn'},
  {title:'Xem và sao chép token',text:'Bấm biểu tượng con mắt cạnh ô Token API. Nhập OTP trên trang GHN rồi sao chép token. Quay lại SnailChat và dán vào ô API token, điền Shop ID GHN rồi lưu kết nối.',
   image:'token',width:660,height:132,alt:'Biểu tượng con mắt được khoanh cạnh ô Token API đang che'}
];

export function GhnConnectionGuide({ close, proceed }) {
  const {copy}=useDisplayLocale();
  return <Dialog title={copy('Hướng dẫn kết nối GHN')} close={close}>
    <div className="ghn-guide">
      <a className="button" href="https://khachhang.ghn.vn/" target="_blank" rel="noopener noreferrer">
        {copy('Mở trang GHN (tab mới)')}
      </a>
      <ol className="ghn-guide-steps">
        {steps.map(({title,text,image,width,height,alt})=><li key={image}>
          <h3>{copy(title)}</h3>
          <p>{copy(text)}</p>
          <img src={'/guides/ghn/'+image+'.webp'} width={width} height={height} alt={copy(alt)}/>
        </li>)}
      </ol>
      <p className="notice">{copy('Chỉ nhập OTP trên GHN. SnailChat cần Shop ID và API token để kết nối.')}</p>
      <div className="action-row">
        {proceed?<><Button onClick={proceed}>{copy('Bỏ qua')}</Button>
          <Button variant="primary" onClick={proceed}>{copy('Tiếp tục thiết lập')}</Button></>:<Button onClick={close}>{copy('Đóng')}</Button>}
      </div>
    </div>
  </Dialog>;
}
