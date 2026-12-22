const labels={name:'họ tên người nhận',phone:'số điện thoại',address:'địa chỉ giao hàng',
 carrier:'hãng giao hàng',addressDetail:'số nhà/đường hoặc thôn/xóm',
 ward:'phường/xã',district:'quận/huyện',province:'tỉnh/thành'};

export function checkoutResponse({fields={},missing=[],issue,items,totals,code,renew=false}){
 if(items&&totals&&code)return (renew?'Báo giá đã cập nhật. ':'')+'Đơn gồm:\n'+items+'\n'+totals+'\nNếu đúng, gửi XÁC NHẬN '+code+'.';
 const recorded=['name','phone','address'].some(key=>fields[key]);
 const intro=recorded?'Shop đã lưu thông tin nhận hàng bạn gửi. ':'Shop đã ghi nhận đơn. ';
 if(issue&&!issue.missingFields?.length)return intro+issue.message+' Shop vẫn giữ giỏ và thông tin nhận hàng.';
 const required=issue?.missingFields??missing;
 return intro+'Bạn gửi thêm '+required.map(key=>labels[key]).join(', ')+' nhé.';
}
