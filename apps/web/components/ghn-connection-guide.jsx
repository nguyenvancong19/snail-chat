'use client';

import { Dialog } from './forms.jsx';
import { Button } from './ui.jsx';
import { useDisplayLocale } from '../lib/display-locale.jsx';
import './ghn-connection-guide.css';

const ghnSteps=[
  {title:'Lấy Shop ID',text:'Đăng nhập GHN, chọn đúng cửa hàng ở thanh trên cùng. Sao chép dãy số trước dấu gạch ngang. Ví dụ trong ảnh minh họa là 1234567.',
   image:'shop-id',width:333,height:65,alt:'Dãy số Shop ID được khoanh ở đầu bộ chọn cửa hàng'},
  {title:'Mở trang Token API',text:'Bấm ảnh đại diện trên thanh bên trái. Vào Bảo mật, rồi bấm Quản lý để mở trang Token API.',
   image:'account',width:90,height:82,alt:'Ảnh đại diện trên thanh bên trái của GHN được khoanh tròn'},
  {title:'Xem và sao chép token',text:'Bấm biểu tượng con mắt cạnh ô Token API. Nhập OTP trên trang GHN rồi sao chép token. Quay lại SnailChat và dán vào ô API token, điền Shop ID GHN rồi lưu kết nối.',
   image:'token',width:660,height:132,alt:'Biểu tượng con mắt được khoanh cạnh ô Token API đang che'}
];

const ghtkSteps=[
  {title:'Mở menu cửa hàng',text:'Đăng nhập GHTK rồi bấm ảnh đại diện của shop ở góc trên bên trái.',
   image:'avatar',width:237,height:60,alt:'Ảnh đại diện shop được khoanh ở góc trên bên trái'},
  {title:'Vào Thông tin tài khoản',text:'Chọn Thông tin tài khoản trong menu vừa mở.',
   image:'account',width:340,height:64,alt:'Mục Thông tin tài khoản trong menu shop'},
  {title:'Mở Cấu hình API',text:'Chọn Cấu hình API, sau đó bấm + Token.',
   image:'api',width:280,height:188,alt:'Mục Cấu hình API và nút + Token'},
  {title:'Gửi yêu cầu tạo token',text:'Đặt tên token, ví dụ SnailChat, chọn thời gian hết hạn và các quyền cần cho chức năng bạn dùng. Bấm Gửi yêu cầu tạo token.',
   image:'create-token',width:800,height:704,alt:'Form nhập tên token, thời gian hết hạn và quyền truy cập'},
  {title:'Xem và sao chép token',text:'Khi token đã được duyệt, bấm Xem ở dòng token đó. Nhập mật khẩu tài khoản trên GHTK để xem token. Sao chép token, quay lại SnailChat, dán vào ô API token và bấm Lưu kết nối.',
   image:'view-token',width:250,height:132,alt:'Nút Xem cạnh trạng thái Đã duyệt'}
];
const guides={
  ghn:{name:'GHN',url:'https://khachhang.ghn.vn/',steps:ghnSteps,
    note:'Chỉ nhập OTP trên GHN. SnailChat cần Shop ID và API token để kết nối.'},
  ghtk:{name:'GHTK',url:'https://khachhang.giaohangtietkiem.vn/web/',steps:ghtkSteps,
    note:'Chỉ nhập mật khẩu tài khoản trên GHTK. Dán API token vào form kết nối của SnailChat.'}
};

export function CarrierConnectionGuide({ carrier, close, proceed }) {
  const {copy}=useDisplayLocale();
  const {name,url,steps,note}=guides[carrier];
  return <Dialog title={copy('Hướng dẫn kết nối '+name)} close={close}>
    <div className="ghn-guide">
      <a className="button" href={url} target="_blank" rel="noopener noreferrer">
        {copy('Mở trang '+name+' (tab mới)')}
      </a>
      <ol className="ghn-guide-steps">
        {steps.map(({title,text,image,width,height,alt})=><li key={image}>
          <h3>{copy(title)}</h3>
          <p>{copy(text)}</p>
          <img src={'/guides/'+carrier+'/'+image+'.webp'} width={width} height={height} alt={copy(alt)}/>
        </li>)}
      </ol>
      <p className="notice">{copy(note)}</p>
      <div className="action-row">
        {proceed?<><Button onClick={proceed}>{copy('Bỏ qua')}</Button>
          <Button variant="primary" onClick={proceed}>{copy('Tiếp tục thiết lập')}</Button></>:<Button onClick={close}>{copy('Đóng')}</Button>}
      </div>
    </div>
  </Dialog>;
}
